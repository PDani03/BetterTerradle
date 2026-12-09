// =====================================================================
//  BetterTerradle: database setup
//
//  Run from the backend folder:
//      node setupDatabase.js              create/update tables, import wiki data if empty
//      node setupDatabase.js --import     also re-download ALL wiki data (after a game update)
//      node setupDatabase.js --no-import  only create/update the tables
//      node setupDatabase.js --reset      DROP every table except `users`, then rebuild
//      node setupDatabase.js --probe      only look at the wiki data and print what it found
//                                         (needs no database, handy for debugging)
//
//  It is safe to run as often as you like. Needs Node 18+ (check: node -v).
//
//  HOW TO CHANGE THE DATABASE LATER
//  Never edit a migration that is already in the list below. Instead, add a
//  NEW migration at the END of the list (see the "ADD NEW MIGRATIONS" marker).
//  The script remembers which migrations already ran (in a table called
//  schema_migrations), so on another computer it runs only the new ones.
// =====================================================================

require("dotenv").config()
const mysql = require("mysql2/promise")

// ---------------------------------------------------------------------
//  Small helpers that migrations can use (they check first, so they never fail
//  just because a column already exists / is already gone)
// ---------------------------------------------------------------------
async function columnExists(conn, table, column) {
    const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column])
    return rows.length > 0
}
async function addColumn(conn, table, column, definition) {
    if (!(await columnExists(conn, table, column)))
        await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`)
}
async function dropColumn(conn, table, column) {
    if (await columnExists(conn, table, column))
        await conn.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``)
}

// ---------------------------------------------------------------------
//  MIGRATIONS: each one runs exactly once per database, in this order.
//  Use `sql` for plain SQL, or `run: async (conn) => {...}` when you need code.
// ---------------------------------------------------------------------
const migrations = [
    {
        name: "001_users",
        // If you already have a users table, this does nothing (IF NOT EXISTS).
        sql: `
            CREATE TABLE IF NOT EXISTS users (
                id       INT AUTO_INCREMENT PRIMARY KEY,
                name     VARCHAR(100) NOT NULL,
                email    VARCHAR(255) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                role     TINYINT NOT NULL DEFAULT 0
            )`,
    },
    {
        name: "002_users_unique_email",
        // Makes sure an OLD users table also has a unique email (new ones already do).
        run: async (conn) => {
            const [rows] = await conn.query(
                `SELECT 1 FROM information_schema.STATISTICS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
                   AND COLUMN_NAME = 'email' AND NON_UNIQUE = 0 AND SEQ_IN_INDEX = 1`
            )
            if (rows.length > 0) return
            try {
                await conn.query("ALTER TABLE users ADD UNIQUE (email)")
            } catch (err) {
                if (err.code === "ER_DUP_ENTRY")
                    throw new Error("Two users share the same email. Fix that in the users table, then run this again.")
                throw err
            }
        },
    },
    {
        name: "003_items",
        sql: `
            CREATE TABLE IF NOT EXISTS items (
                itemid       INT PRIMARY KEY,         -- Terraria's own item number
                name         VARCHAR(150) NOT NULL,
                types        TEXT NULL,               -- (removed again in migration 008)
                stack        INT NULL,
                damage       INT NULL,
                damagetype   VARCHAR(50) NULL,
                damage_class VARCHAR(10) NULL,
                knockback    DECIMAL(6,2) NULL,
                use_time     INT NULL,
                rarity       INT NULL,
                buy          INT NULL,                -- (removed again in migration 008)
                sell         INT NULL,
                is_weapon    TINYINT NOT NULL DEFAULT 0,
                INDEX idx_items_weapon (is_weapon)
            )`,
    },
    {
        name: "004_npcs",
        sql: `
            CREATE TABLE IF NOT EXISTS npcs (
                npcid       INT PRIMARY KEY,
                name        VARCHAR(150) NOT NULL,
                types       TEXT NULL,                -- (removed again in migration 009)
                environment TEXT NULL,                -- (removed again in migration 009)
                ai          VARCHAR(100) NULL,        -- (removed again in migration 009)
                damage      INT NULL,
                life        INT NULL,
                defense     INT NULL,
                knockback   DECIMAL(6,2) NULL         -- (removed again in migration 009)
            )`,
    },
    {
        name: "005_recipes",
        sql: `
            CREATE TABLE IF NOT EXISTS recipes (
                id          INT PRIMARY KEY,
                result_id   INT NULL,
                result_name VARCHAR(150) NOT NULL,
                amount      INT NOT NULL DEFAULT 1,
                station     VARCHAR(255) NULL,
                INDEX idx_recipes_result (result_id)
            );
            CREATE TABLE IF NOT EXISTS recipe_ingredients (
                id              INT AUTO_INCREMENT PRIMARY KEY,
                recipe_id       INT NOT NULL,
                ingredient_name VARCHAR(150) NOT NULL,
                ingredient_id   INT NULL,             -- filled in when the name matches an item
                quantity        INT NOT NULL DEFAULT 1,
                FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
            )`,
    },
    {
        name: "006_games",
        // Needs code because user_id must have EXACTLY the same type as users.id
        // (including unsigned), which depends on how your users table was made.
        run: async (conn) => {
            const [[col]] = await conn.query(
                `SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'id'`
            )
            await conn.query(`
                CREATE TABLE IF NOT EXISTS games (
                    id          INT AUTO_INCREMENT PRIMARY KEY,
                    user_id     ${col.t} NULL,                  -- NULL = guest
                    mode        ENUM('daily','random') NOT NULL,
                    category    VARCHAR(20) NOT NULL,           -- 'weapons' | 'npcs' | 'items'
                    answer_id   INT NOT NULL,                   -- itemid or npcid, depending on category
                    play_date   DATE NULL,                      -- only set for daily games
                    started_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    finished_at DATETIME NULL,                  -- NULL while the game is running
                    guess_count INT NOT NULL DEFAULT 0,
                    solved      TINYINT NOT NULL DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    -- one daily game per user, per day, per category
                    -- (random games have play_date = NULL, and NULLs never clash)
                    UNIQUE KEY uniq_daily (user_id, play_date, category)
                )`)
            await conn.query(`
                CREATE TABLE IF NOT EXISTS guesses (
                    id         INT AUTO_INCREMENT PRIMARY KEY,
                    game_id    INT NOT NULL,
                    guess_id   INT NOT NULL,                    -- itemid or npcid that was guessed
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
                )`)
        },
    },
    {
        name: "007_daily_override",
        // Lets an admin replace the seeded "weapon/npc/item of the day".
        sql: `
            CREATE TABLE IF NOT EXISTS daily_override (
                play_date DATE NOT NULL,
                category  VARCHAR(20) NOT NULL,
                answer_id INT NOT NULL,
                PRIMARY KEY (play_date, category)
            )`,
    },
    {
        name: "008_items_from_game_data",
        // The wiki's game-data module gives different fields than the old plan,
        // so reshape the items table. (Doing this as a NEW migration is exactly how
        // you change a table that already exists on other computers.)
        run: async (conn) => {
            await dropColumn(conn, "items", "types")
            await dropColumn(conn, "items", "buy")
            await addColumn(conn, "items", "internal_name", "VARCHAR(150) NULL")
            await addColumn(conn, "items", "crit", "INT NULL")
            await addColumn(conn, "items", "value", "INT NULL")        // raw value in copper
            await addColumn(conn, "items", "defense", "INT NULL")
            await addColumn(conn, "items", "shoots", "TINYINT NOT NULL DEFAULT 0")
            await addColumn(conn, "items", "auto_reuse", "TINYINT NOT NULL DEFAULT 0")
            await addColumn(conn, "items", "research", "INT NULL")     // Journey-mode research count
            await addColumn(conn, "items", "category", "VARCHAR(12) NULL")
            await addColumn(conn, "items", "image_url", "VARCHAR(255) NULL")
            await conn.query("CREATE INDEX idx_items_category ON items (category)")
        },
    },
    {
        name: "009_npcs_from_game_data",
        run: async (conn) => {
            for (const c of ["types", "environment", "ai", "knockback"]) await dropColumn(conn, "npcs", c)
            await addColumn(conn, "npcs", "kb_resist", "DECIMAL(5,2) NULL")   // 1 = normal knockback, 0 = immune
            await addColumn(conn, "npcs", "value", "INT NULL")                  // coin drop, in copper
            await addColumn(conn, "npcs", "ai_style", "INT NULL")
            await addColumn(conn, "npcs", "flies", "TINYINT NOT NULL DEFAULT 0")
            await addColumn(conn, "npcs", "phases", "TINYINT NOT NULL DEFAULT 0")  // passes through walls
            await addColumn(conn, "npcs", "category", "VARCHAR(10) NULL")       // boss / town / critter / enemy
            await conn.query("CREATE INDEX idx_npcs_category ON npcs (category)")
        },
    },

    // ============== ADD NEW MIGRATIONS ABOVE THIS LINE ==============
    // Example:
    // { name: "010_users_add_avatar", sql: "ALTER TABLE users ADD COLUMN avatar VARCHAR(255) NULL" },
]

// =====================================================================
//  WIKI ACCESS
//  The wiki blocks normal Cargo queries, so we read its data modules instead.
//  Editors regenerate those from the game files at every Terraria update.
//  (Terraria Wiki text is CC BY-NC-SA 4.0: credit the wiki, no commercial use.)
// =====================================================================
const API = "https://terraria.wiki.gg/api.php"
// The wiki may refuse requests without a User-Agent. Put your contact in .env (WIKI_USER_AGENT).
const USER_AGENT = process.env.WIKI_USER_AGENT || "BetterTerradle/0.1 (Node.js; student project)"
const sleep = ms => new Promise(r => setTimeout(r, ms))

// Calls action=query and follows "continue" until the wiki has sent everything.
// Returns an array with one entry per response.
async function wikiQuery(params) {
    const responses = []
    let cont = {}
    for (let i = 0; i < 100; i++) {
        const qs = new URLSearchParams({ action: "query", format: "json", ...params, ...cont })
        const res = await fetch(`${API}?${qs}`, { headers: { "User-Agent": USER_AGENT } })
        if (!res.ok) throw new Error(`Wiki answered with HTTP ${res.status}`)
        let json
        try { json = await res.json() }
        catch { throw new Error("The wiki did not return JSON. The API address may be wrong.") }
        if (json.error) throw new Error(`Wiki error: ${JSON.stringify(json.error)}`)
        responses.push(json)
        if (!json.continue) break
        cont = json.continue
    }
    return responses
}

// Text of one or more pages: Map(title -> wikitext)
async function fetchPageTexts(titles) {
    const out = new Map()
    for (const resp of await wikiQuery({
        titles: titles.join("|"), prop: "revisions", rvprop: "content", rvslots: "main",
    })) {
        for (const page of Object.values(resp.query?.pages ?? {})) {
            const text = page.revisions?.[0]?.slots?.main?.["*"]
            if (text !== undefined) out.set(page.title, text)
        }
    }
    return out
}

// The data modules hold one big JSON text inside a Lua long string: [=====[ {...} ]=====]
function extractModuleJson(lua, title = "module") {
    const m = lua.match(/\[(=+)\[([\s\S]*?)\]\1\]/)
    if (!m) throw new Error(`No embedded JSON block found in ${title}`)
    try { return JSON.parse(m[2]) }
    catch { throw new Error(`The data inside ${title} is not valid JSON`) }
}

async function fetchModuleJson(title) {
    const texts = await fetchPageTexts([title])
    const lua = texts.get(title)
    if (!lua) throw new Error(`No content found for ${title}`)
    return extractModuleJson(lua, title)
}

// Module:Npcinfo/data is NOT json. It is a real Lua table that looks like this:
//     return {
//     [0] = { ["lifeMax"] = 0, ["knockBackResist"] = 1, ["boss"] = false, ... },   <- defaults
//     [1] = { ["name"] = "Blue Slime", ["lifeMax"] = 25, ["damage"] = 7, ... },    <- one per NPC
//     }
// Every NPC only lists what differs from the defaults in [0]. We read it with a small
// tokenizer: it finds `[id] = {`, `["key"] = value` and `}` without caring about layout.
function luaValue(raw) {
    if (raw === "true") return true
    if (raw === "false") return false
    if (raw === "nil") return null
    if (raw.startsWith('"')) {
        try { return JSON.parse(raw) } catch { return raw.slice(1, -1) }
    }
    const n = Number(raw)
    return Number.isNaN(n) ? raw : n
}

function parseLuaNpcTable(lua) {
    const token = /\[(-?\d+)\]\s*=\s*\{|\["([^"\n]+)"\]\s*=\s*\{|\["([^"\n]+)"\]\s*=\s*("(?:[^"\\\n]|\\.)*"|[^,}\s]+)|\}/g
    const raw = new Map()
    let current = null, depth = 0, m
    while ((m = token.exec(lua)) !== null) {
        if (m[1] !== undefined) {                      // [12] = {
            if (depth === 0) { current = {}; raw.set(parseInt(m[1], 10), current) }
            depth++
        } else if (m[2] !== undefined) {               // ["something"] = {   (a nested table: skipped)
            depth++
        } else if (m[3] !== undefined) {               // ["key"] = value
            if (depth === 1) current[m[3]] = luaValue(m[4])
        } else if (depth > 0) {                        // }
            depth--
            if (depth === 0) current = null
        }
    }
    if (raw.size === 0) throw new Error("Found no NPC entries in Module:Npcinfo/data")

    const defaults = raw.get(0) ?? {}
    const npcs = new Map()
    for (const [id, entry] of raw) if (id !== 0) npcs.set(id, { ...defaults, ...entry })
    const version = lua.match(/\['_terrariaversion'\]\s*=\s*'([^']*)'/)?.[1] ?? "unknown"
    return { npcs, version }
}

async function fetchNpcData() {
    const title = "Module:Npcinfo/data"
    const lua = (await fetchPageTexts([title])).get(title)
    if (!lua) throw new Error(`No content found for ${title}`)
    return parseLuaNpcTable(lua)
}

// ---------------------------------------------------------------------
//  Converting wiki data into our rows
// ---------------------------------------------------------------------
const num = v => (typeof v === "number" && Number.isFinite(v) ? v : null)
const flag = v => (v ? 1 : 0)

// The game data only stores values that differ from the default, so a missing
// field means "default" (0 / false / -1). That is why we test with >= and ?.
function classifyItem(it) {
    const hasDamage = it.damage > 0
    const slot = it.headSlot >= 0 || it.bodySlot >= 0 || it.legSlot >= 0
    if (hasDamage && !it.accessory && !it.ammo && !it.pick && !it.axe && !it.hammer) return "weapon"
    if (it.accessory) return "accessory"
    if (it.defense > 0 && slot) return "armor"
    if (it.vanity) return "vanity"
    if (it.createTile >= 0 || it.createWall >= 0) return "placeable"
    if (it.consumable) return "consumable"
    if (it.material) return "material"
    return "other"
}

// melee / ranged / magic / summon. Sentries are summons too, but the raw value is kept.
function damageTypeOf(it) {
    for (const t of ["melee", "ranged", "magic", "summon", "sentry"]) if (it[t]) return t
    return null
}

function spriteUrl(name) {
    return `https://terraria.wiki.gg/wiki/Special:FilePath/${encodeURIComponent(name.replace(/ /g, "_"))}.png`
}

function itemRow(itemid, it) {
    const damagetype = damageTypeOf(it)
    const damageClass = damagetype === "sentry" ? "summon" : damagetype ?? "other"
    const category = classifyItem(it)
    const value = num(it.value) ?? 0
    return [
        itemid, it.name, it.internalName ?? null, num(it.maxStack) ?? 1,
        it.damage > 0 ? it.damage : null, damagetype, damageClass,
        it.knockBack > 0 ? it.knockBack : null, num(it.crit), it.useTime > 0 ? it.useTime : null,
        num(it.rare) ?? 0, value, Math.floor(value / 5),   // sell price = value / 5
        it.defense > 0 ? it.defense : null, flag(it.shoot > 0), flag(it.autoReuse),
        num(it.sacrifices), category, category === "weapon" ? 1 : 0, spriteUrl(it.name),
    ]
}

function classifyNpc(n) {
    if (n.boss) return "boss"
    if (n.townNPC) return "town"
    if (n.catchItem > 0 || n.friendly) return "critter"
    return "enemy"
}

function npcRow(npcid, n, name) {
    return [
        npcid, name, n.damage > 0 ? n.damage : null, num(n.lifeMax) ?? num(n.life), n.defense > 0 ? n.defense : 0,
        num(n.knockBackResist), num(n.value), classifyNpc(n),
        num(n.aiStyle), flag(n.noGravity), flag(n.noTileCollide),
    ]
}

// ---------------------------------------------------------------------
//  Recipes: they only exist as wikitext on pages like Recipes/Furnace/register
//    {{recipes/register
//     | result = Luminite Brick | resultid = 3461 | amount = 5
//     | station = Furnace
//     | Stone Block | 5
//     | Luminite | 1
//    }}
// ---------------------------------------------------------------------
function findTemplates(text, name) {
    const found = []
    const start = "{{" + name.toLowerCase()
    const lower = text.toLowerCase()
    let from = 0
    while (true) {
        const i = lower.indexOf(start, from)
        if (i === -1) break
        let depth = 0, j = i
        for (; j < text.length - 1; j++) {                 // find the matching }}
            if (text.startsWith("{{", j)) { depth++; j++ }
            else if (text.startsWith("}}", j)) { depth--; j++; if (depth === 0) break }
        }
        found.push(text.slice(i + start.length, j - 1))    // the part between the name and }}
        from = j + 1
    }
    return found
}

// Split on "|" but not inside {{ }} or [[ ]]
function splitTopLevel(s) {
    const parts = []
    let depth = 0, cur = ""
    for (let i = 0; i < s.length; i++) {
        const two = s.slice(i, i + 2)
        if (two === "{{" || two === "[[") { depth++; cur += two; i++; continue }
        if (two === "}}" || two === "]]") { depth--; cur += two; i++; continue }
        if (s[i] === "|" && depth === 0) { parts.push(cur); cur = ""; continue }
        cur += s[i]
    }
    parts.push(cur)
    return parts
}

// [[Wood]] -> Wood,   [[Iron Bar|iron]] -> iron
const cleanWiki = s => decode(s).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").trim()

function parseRecipePage(title, wikitext) {
    const text = wikitext.replace(/<!--[\s\S]*?-->/g, "")   // ignore commented-out recipes
    const stationFromTitle = title.split("/")[1] ?? null    // "Recipes/Furnace/register" -> "Furnace"
    const recipes = []
    for (const inner of findTemplates(text, "recipes/register")) {
        const named = {}, positional = []
        for (const raw of splitTopLevel(inner).slice(1)) {
            const part = raw.trim()
            if (!part) continue
            const m = part.match(/^(\w+)\s*=\s*([\s\S]*)$/)
            if (m) named[m[1].toLowerCase()] = m[2].trim()
            else positional.push(part)
        }
        const result = cleanWiki(named.result ?? "")
        if (!result) continue

        const ingredients = []
        for (let i = 0; i < positional.length; i += 2) {
            const name = cleanWiki(positional[i])
            const qty = parseInt(positional[i + 1], 10)
            if (name) ingredients.push({ name, qty: Number.isNaN(qty) ? 1 : qty })
        }
        const stations = Object.keys(named).filter(k => /^station\d*$/.test(k)).map(k => cleanWiki(named[k])).filter(Boolean)
        recipes.push({
            result,
            resultid: parseInt(named.resultid, 10) || null,
            amount: parseInt(named.amount, 10) || 1,
            station: stations.join(", ") || stationFromTitle,
            ingredients,
        })
    }
    return recipes
}

async function fetchAllRecipes() {
    // 1. which pages exist?
    const titles = []
    for (const resp of await wikiQuery({ list: "allpages", apprefix: "Recipes/", aplimit: "500" }))
        for (const p of resp.query?.allpages ?? []) if (p.title.endsWith("/register")) titles.push(p.title)
    if (titles.length === 0) throw new Error("Found no Recipes/.../register pages on the wiki")
    console.log(`  found ${titles.length} recipe pages`)

    // 2. download their text 50 at a time, and parse
    const recipes = []
    for (let i = 0; i < titles.length; i += 50) {
        const texts = await fetchPageTexts(titles.slice(i, i + 50))
        for (const [title, text] of texts) recipes.push(...parseRecipePage(title, text))
        process.stdout.write(`\r  parsed ${recipes.length} recipes`)
        await sleep(300)
    }
    process.stdout.write("\n")
    return recipes
}

// The wiki sometimes returns "Night&#039;s Edge" instead of "Night's Edge"
const decode = s => (s ?? "")
    .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")

// Insert many rows in chunks. `sql` must contain "VALUES ?".
async function insertChunks(conn, sql, rows, size = 500) {
    for (let i = 0; i < rows.length; i += size) await conn.query(sql, [rows.slice(i, i + size)])
}

// =====================================================================
//  IMPORTERS
// =====================================================================
async function importItems(conn) {
    const data = await fetchModuleJson("Module:Iteminfo/data")
    const rows = []
    for (const [idStr, it] of Object.entries(data)) {
        const itemid = parseInt(idStr, 10)
        if (Number.isNaN(itemid) || itemid <= 0 || !it || typeof it !== "object" || !it.name) continue
        rows.push(itemRow(itemid, it))
    }
    if (rows.length === 0) throw new Error("No items found in the module")

    await insertChunks(conn,
        `INSERT INTO items (itemid,name,internal_name,stack,damage,damagetype,damage_class,knockback,crit,use_time,
                            rarity,\`value\`,sell,defense,shoots,auto_reuse,research,category,is_weapon,image_url)
         VALUES ?
         ON DUPLICATE KEY UPDATE name=VALUES(name), internal_name=VALUES(internal_name), stack=VALUES(stack),
            damage=VALUES(damage), damagetype=VALUES(damagetype), damage_class=VALUES(damage_class),
            knockback=VALUES(knockback), crit=VALUES(crit), use_time=VALUES(use_time), rarity=VALUES(rarity),
            \`value\`=VALUES(\`value\`), sell=VALUES(sell), defense=VALUES(defense), shoots=VALUES(shoots),
            auto_reuse=VALUES(auto_reuse), research=VALUES(research), category=VALUES(category),
            is_weapon=VALUES(is_weapon), image_url=VALUES(image_url)`,
        rows)

    const [[{ n }]] = await conn.query("SELECT COUNT(*) AS n FROM items")
    console.log(`  items saved: ${n}`)
    const [byCat] = await conn.query("SELECT category, COUNT(*) AS n FROM items GROUP BY category ORDER BY n DESC")
    console.table(byCat)
    const [byClass] = await conn.query("SELECT damage_class, COUNT(*) AS n FROM items WHERE is_weapon = 1 GROUP BY damage_class")
    console.table(byClass)
    const [sample] = await conn.query("SELECT name FROM items WHERE is_weapon = 1 ORDER BY RAND() LIMIT 15")
    console.log("  random 'weapons', do these look right?\n  " + sample.map(s => s.name).join(", "))
}

async function importNpcs(conn) {
    const { npcs, version } = await fetchNpcData()
    console.log(`  NPC data is from Terraria ${version}: ${npcs.size} entries`)
    // Positive ids first, so if two NPCs share a name the normal one wins
    const entries = [...npcs.entries()]
        .sort((a, b) => (a[0] > 0 ? 0 : 1) - (b[0] > 0 ? 0 : 1) || a[0] - b[0])

    const seenNames = new Set()
    const rows = []
    for (const [npcid, n] of entries) {
        const name = decode(n.name ?? n.displayName ?? "").trim()
        if (!name || seenNames.has(name.toLowerCase())) continue
        if (!(n.lifeMax > 1) && !n.friendly) continue          // skips projectile-like / internal NPCs
        seenNames.add(name.toLowerCase())
        rows.push(npcRow(npcid, n, name))
    }
    if (rows.length === 0) throw new Error("No NPCs found in the module")

    await insertChunks(conn,
        `INSERT INTO npcs (npcid,name,damage,life,defense,kb_resist,\`value\`,category,ai_style,flies,phases)
         VALUES ?
         ON DUPLICATE KEY UPDATE name=VALUES(name), damage=VALUES(damage), life=VALUES(life),
            defense=VALUES(defense), kb_resist=VALUES(kb_resist), \`value\`=VALUES(\`value\`),
            category=VALUES(category), ai_style=VALUES(ai_style), flies=VALUES(flies), phases=VALUES(phases)`,
        rows)

    const [[{ n }]] = await conn.query("SELECT COUNT(*) AS n FROM npcs")
    console.log(`  npcs saved: ${n}`)
    const [byCat] = await conn.query("SELECT category, COUNT(*) AS n FROM npcs GROUP BY category")
    console.table(byCat)
    const [sample] = await conn.query("SELECT name, category, life, damage, defense FROM npcs ORDER BY RAND() LIMIT 6")
    console.table(sample)
}

async function importRecipes(conn) {
    const parsed = await fetchAllRecipes()
    if (parsed.length === 0) throw new Error("No recipes could be parsed")

    const recipes = [], ingredients = []
    parsed.forEach((r, i) => {
        const id = i + 1 // we wipe and refill the table, so we can number the rows ourselves
        recipes.push([id, r.resultid, r.result, r.amount, r.station])
        for (const ing of r.ingredients) ingredients.push([id, ing.name, ing.qty])
    })

    // Replace everything in one go; if something fails, the old recipes stay
    await conn.beginTransaction()
    try {
        await conn.query("DELETE FROM recipe_ingredients")
        await conn.query("DELETE FROM recipes")
        await insertChunks(conn, "INSERT INTO recipes (id,result_id,result_name,amount,station) VALUES ?", recipes)
        await insertChunks(conn, "INSERT INTO recipe_ingredients (recipe_id,ingredient_name,quantity) VALUES ?", ingredients)
        await conn.commit()
    } catch (err) {
        await conn.rollback()
        throw err
    }

    // Link ingredient names to item ids where the name matches an item exactly
    await conn.query(
        `UPDATE recipe_ingredients ri JOIN items i ON i.name = ri.ingredient_name
         SET ri.ingredient_id = i.itemid`)

    const [[{ linked }]] = await conn.query("SELECT COUNT(*) AS linked FROM recipe_ingredients WHERE ingredient_id IS NOT NULL")
    console.log(`  recipes saved: ${recipes.length}, ingredient rows: ${ingredients.length} (${linked} matched to an item id)`)
    if (ingredients.length < recipes.length)
        console.log("  WARNING: fewer ingredient rows than recipes. The page format may differ, tell Claude.")
    const [sample] = await conn.query(
        `SELECT r.result_name, r.station, GROUP_CONCAT(CONCAT(ri.quantity,'x ',ri.ingredient_name) SEPARATOR ', ') AS ingredients
         FROM recipes r JOIN recipe_ingredients ri ON ri.recipe_id = r.id
         GROUP BY r.id ORDER BY RAND() LIMIT 5`)
    console.table(sample)
}

// =====================================================================
//  --probe: look at the wiki data without touching any database.
//  Everything is printed AND saved to probe-output.txt (you can upload that file).
// =====================================================================
async function probe() {
    const lines = []
    const log = (...a) => { const t = a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" "); lines.push(t); console.log(t) }

    log("=== ITEMS (Module:Iteminfo/data) ===")
    try {
        const items = await fetchModuleJson("Module:Iteminfo/data")
        const list = Object.entries(items).filter(([id, it]) => +id > 0 && it?.name)
        log(`${list.length} items with a name`)
        const byCat = {}
        for (const [, it] of list) byCat[classifyItem(it)] = (byCat[classifyItem(it)] ?? 0) + 1
        log("categories:", byCat)
        for (const name of ["Zenith", "Wooden Arrow", "Iron Pickaxe", "Dirt Block", "Iron Helmet", "Hermes Boots", "Lesser Healing Potion", "Dart Pistol"]) {
            const found = list.find(([, it]) => it.name === name)
            log(`raw ${name}:`, found ? found[1] : "NOT FOUND")
        }
        const weapons = list.filter(([, it]) => classifyItem(it) === "weapon").map(([, it]) => it.name)
        log(`${weapons.length} weapons. 40 random ones:`, [...weapons].sort(() => Math.random() - 0.5).slice(0, 40).join(", "))
    } catch (err) { log("FAILED:", err.message) }

    log("\n=== NPCS (Module:Npcinfo/data) ===")
    try {
        const { npcs, version } = await fetchNpcData()
        log(`Terraria ${version}, ${npcs.size} entries`)
        const pick = id => { const n = npcs.get(id); return n && { name: n.name, lifeMax: n.lifeMax, damage: n.damage, defense: n.defense, knockBackResist: n.knockBackResist, value: n.value, boss: n.boss, townNPC: n.townNPC, friendly: n.friendly, catchItem: n.catchItem, aiStyle: n.aiStyle, noGravity: n.noGravity } }
        for (const id of [1, 4, 17, 46, 50, 25]) log(`npc ${id}:`, pick(id) ?? "NOT FOUND")
        const byCat = {}
        for (const [, n] of npcs) if (n.name && (n.lifeMax > 1 || n.friendly)) byCat[classifyNpc(n)] = (byCat[classifyNpc(n)] ?? 0) + 1
        log("categories:", byCat)
    } catch (err) { log("FAILED:", err.message) }

    log("\n=== RECIPES (Recipes/.../register pages) ===")
    try {
        const recipes = await fetchAllRecipes()
        const noIng = recipes.filter(r => r.ingredients.length === 0)
        const noId = recipes.filter(r => !r.resultid)
        log(`${recipes.length} recipes parsed. Without ingredients: ${noIng.length}. Without result id: ${noId.length}`)
        const stations = {}
        for (const r of recipes) stations[r.station ?? "?"] = (stations[r.station ?? "?"] ?? 0) + 1
        log("stations:", stations)
        for (const r of [...recipes].sort(() => Math.random() - 0.5).slice(0, 6)) log("sample:", r)
        if (noIng.length) log("recipes without ingredients, first 5:", noIng.slice(0, 5))
    } catch (err) { log("FAILED:", err.message) }

    require("fs").writeFileSync("probe-output.txt", lines.join("\n"), "utf8")
    console.log("\nSaved everything to probe-output.txt")
}

// =====================================================================
//  MAIN
// =====================================================================
async function resetEverythingExceptUsers(conn) {
    await conn.query("SET FOREIGN_KEY_CHECKS = 0")
    const [tables] = await conn.query("SHOW TABLES")
    for (const row of tables) {
        const t = Object.values(row)[0]
        if (t === "users") continue
        await conn.query(`DROP TABLE \`${t}\``)
        console.log(`  dropped ${t}`)
    }
    await conn.query("SET FOREIGN_KEY_CHECKS = 1")
}

async function runMigrations(conn) {
    await conn.query(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
            name VARCHAR(100) PRIMARY KEY,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`)
    const [done] = await conn.query("SELECT name FROM schema_migrations")
    const applied = new Set(done.map(r => r.name))

    let count = 0
    for (const m of migrations) {
        if (applied.has(m.name)) continue
        console.log(`  applying ${m.name}`)
        if (m.sql) await conn.query(m.sql)
        else await m.run(conn)
        await conn.query("INSERT INTO schema_migrations (name) VALUES (?)", [m.name])
        count++
    }
    console.log(count === 0 ? "  tables are up to date." : `  applied ${count} migration(s).`)
}

async function main() {
    const args = process.argv.slice(2)
    if (args.includes("--probe")) return probe()

    const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME } = process.env
    if (!DB_HOST || !DB_USER || !DB_NAME)
        throw new Error("Missing DB_HOST, DB_USER or DB_NAME. Create backend/.env (see .env.example).")
    if (!/^[A-Za-z0-9_]+$/.test(DB_NAME))
        throw new Error("DB_NAME may only contain letters, numbers and underscores.")

    // We connect WITHOUT a database first, because the database might not exist yet.
    const conn = await mysql.createConnection({
        host: DB_HOST, user: DB_USER, password: DB_PASSWORD, multipleStatements: true,
    })
    try {
        await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
        await conn.query(`USE \`${DB_NAME}\``)
        console.log(`Using database "${DB_NAME}"`)

        if (args.includes("--reset")) {
            console.log("\nResetting (users are kept):")
            await resetEverythingExceptUsers(conn)
        }

        console.log("\nTables:")
        await runMigrations(conn)

        if (args.includes("--no-import")) return console.log("\nSkipped wiki import (--no-import).")

        // items first: recipes link their ingredients to it
        const force = args.includes("--import")
        for (const [table, importer] of [["items", importItems], ["npcs", importNpcs], ["recipes", importRecipes]]) {
            const [[{ n }]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\``)
            if (n > 0 && !force) { console.log(`\n${table}: already has ${n} rows, skipping (use --import to refresh)`); continue }
            console.log(`\nImporting ${table} from the Terraria Wiki:`)
            try {
                await importer(conn)
            } catch (err) {
                // One failed download shouldn't undo the tables. Run again later.
                console.log(`  FAILED: ${err.message}\n  The tables are fine. Run the script again later to retry.`)
                process.exitCode = 1
            }
        }
        console.log("\nDone.")
    } finally {
        // Closes THIS script's own connection so the program can exit (see notes).
        await conn.end()
    }
}

module.exports = {
    migrations, extractModuleJson, classifyItem, itemRow, classifyNpc, npcRow,
    parseRecipePage, findTemplates, splitTopLevel, decode, parseLuaNpcTable,
}

if (require.main === module) {
    main().catch(err => { console.error("\nSetup failed:", err.message); process.exitCode = 1 })
}
