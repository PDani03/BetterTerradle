export default function UserHome({ userParam }) {
    return (
        <>
            <h1>Profile</h1>
            <p>Data:</p>
            <p>Name: {userParam.name}, Email: {userParam.email}, Role: {userParam.role == 1 ? "admin" : "user"}</p>
        </>
    )
}