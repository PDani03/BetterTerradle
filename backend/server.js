const express = require("express")
const cors = require("cors")
const bcrypt = require("bcrypt")
const db = require("./db")
const jwt = require("jsonwebtoken")
const app = express()

app.use(cors())
app.use(express.json())
const PORT = 3000

app.post("/api/register", async(req,res)=>{
    try {
        const {name, email, password} = req.body

        const [users] = await db.query("SELECT id FROM users WHERE email=?",[email])
        if (users.length>0) return res.status(400).json({message:"ez az email cím már létezik!"})
        
        const hashedPw = await bcrypt.hash(password,10)
        await db.query("INSERT INTO users (name,email,password,role) VALUES (?,?,?,0)",[name, email, hashedPw])
        res.json({message:"sikeres regisztráció!"})
    } catch (error) {
        console.log(error)
        res.status(500).json({message:"szerverhiba"})
    }
})

app.post("/api/login", async(req,res)=>{
    try {
        const {email, password} = req.body

        const [users] = await db.query("SELECT * FROM users WHERE email=?",[email])
        if (users.length===0) return res.status(400).json({message:"helytelen email-cím vagy jelszó!"})
        const user = users[0]

        const correctPw = await bcrypt.compare(password, user.password)
        if (!correctPw) return res.status(400).json({message:"helytelen email-cím vagy jelszó!"})

        const token = jwt.sign({id:user.id, role:user.role}, process.env.JWT_SECRET, {expiresIn:"1h"})
        res.json({
            message:"sikeres bejelentkezés!",
            token:token,
            user:{
                id:user.id,
                name:user.name,
                email:user.email,
                role:user.role
            }
        })
    } catch (error) {
        console.log(error)
        res.status(500).json({message:"szerverhiba"})
    }
})

app.listen(PORT, ()=>{
    console.log(`a szerver elindult a ${PORT} porton`)
})