export default function UserHome({ userParam }) {
    return (
        <>
            <h1>Profil</h1>
            <p>adatok:</p>
            <p>név: {userParam.name}, email cím: {userParam.email}, jogosultság: {userParam.role == 1 ? "admin" : "vendég"}</p>
        </>
    )
}