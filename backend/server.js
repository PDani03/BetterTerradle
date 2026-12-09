const express = require("express")
const cors = require("cors")
const bcrypt = require("bcrypt")
const db = require("./db")
const jwt = require("jsonwebtoken")
const { authMiddleware, adminMiddleware } = require("./authMiddleware")
const app = express()

app.use(cors())
app.use(express.json())
const PORT = 3000

app.post("/api/register", async (req, res) => {
    try {
        const { name, email, password } = req.body

        const [users] = await db.query("SELECT id FROM users WHERE email=?", [email])
        if (users.length > 0) return res.status(400).json({ message: "This email already exists!" })

        const hashedPw = await bcrypt.hash(password, 10)
        await db.query("INSERT INTO users (name,email,password,role) VALUES (?,?,?,0)", [name, email, hashedPw])
        res.json({ message: "Successful registration!" })
    } catch (error) {
        console.log(error)
        res.status(500).json({ message: "Server error" })
    }
})

app.post("/api/login", async (req, res) => {
    try {
        const { email, password } = req.body

        const [users] = await db.query("SELECT * FROM users WHERE email=?", [email])
        if (users.length === 0) return res.status(400).json({ message: "Incorrect email or password!" })
        const user = users[0]

        const correctPw = await bcrypt.compare(password, user.password)
        if (!correctPw) return res.status(400).json({ message: "Incorrect email or password!" })

        const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" })
        res.json({
            message: "Successful login!",
            token: token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        })
    } catch (error) {
        console.log(error)
        res.status(500).json({ message: "Server error" })
    }
})

app.put("/api/updateUser", authMiddleware, async (req, res) => {
    try {
        const { name, email } = req.body
        const id = req.user.id

        if (
            !name?.trim() ||
            !email?.trim()
        ) {
            return res.status(400).json({ message: "Bad data!" })
        }

        const [result] = await db.query(
            "UPDATE users SET name=?, email=? WHERE id = ?",
            [name, email, id],
        )
        if (result.affectedRows === 0) {
            return res.status(404).json({ message: "No such user exists" })
        }
        

        const [users] = await db.query("SELECT * FROM users WHERE id=?", [id])
        const user = users[0]

        res.json({
            message: "User data updated!",
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        })

    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ message: "New email address already in use." })
        }
        console.log(error);
        res.status(500).json({ message: "Server error" })
    }
})

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`)
})