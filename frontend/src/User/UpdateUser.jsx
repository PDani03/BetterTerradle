import { useState, useEffect } from "react"
import { Form, Button } from "react-bootstrap"

export default function UpdateUser({ userParam, setUserParam }) {
    const [name, setName] = useState("")
    const [email, setEmail] = useState("")

    async function updateUser(e) {
        e.preventDefault()
        try {
            const response = await fetch(`http://localhost:3000/api/updateUser/${userParam.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
                body: JSON.stringify({ name, email })
            })
            const data = await response.json()
            alert(data.message)

            if (response.status === 401) {
                localStorage.removeItem("token")
                localStorage.removeItem("user")
                window.location.href = "/login"
                return
            }
            if (response.ok) {
                localStorage.setItem("user", JSON.stringify(data.user))
                setUserParam(data.user)
                setName(data.user.name)
                setEmail(data.user.email)
            }
        } catch (error) {
            alert("Server error")
        }
    }

    useEffect(()=>{
        setName(userParam.name)
        setEmail(userParam.email)
    },[])
    
    return (
        <>
            <div className="container mt-4">
                <h1>{userParam.name}</h1> <br/>
                <div className="row">
                    <div className="col-md">
                        <h2>Update info</h2>
                        <Form onSubmit={updateUser}>

                            <Form.Group className="mb-3">
                                <Form.Label>Name</Form.Label>
                                <Form.Control value={name} onChange={e => setName(e.target.value)} placeholder="Name" required />
                            </Form.Group>

                            <Form.Group className="mb-3">
                                <Form.Label>Email</Form.Label>
                                <Form.Control type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" required />
                            </Form.Group>

                            <Button type="submit" variant="primary">Update</Button>
                        </Form>
                    </div>
                </div>
            </div>
        </>
    )
}