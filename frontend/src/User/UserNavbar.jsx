import Container from 'react-bootstrap/Container';
import Nav from 'react-bootstrap/Nav';
import Navbar from 'react-bootstrap/Navbar';
import { Button } from 'react-bootstrap';

export default function UserNavbar({ logoutParam }) {
    return (
        <>
            <Navbar expand="lg" className="bg-body-tertiary">
                <Container>
                    <Navbar.Brand href="/">Daily</Navbar.Brand>
                    <Navbar.Toggle aria-controls="basic-navbar-nav" />
                    <Navbar.Collapse id="basic-navbar-nav">
                        <Nav className="me-auto">
                            <Nav.Link href="/random">Random</Nav.Link>
                            <Nav.Link href="/history">History</Nav.Link>
                            <Nav.Link href="/leaderboard">Leaderboard</Nav.Link>
                            <Nav.Link href="/updateUser">Update your info</Nav.Link>
                            <Button variant="secondary" onClick={logoutParam}>
                                Logout
                            </Button>
                        </Nav>
                    </Navbar.Collapse>
                </Container>
            </Navbar>
        </>
    )
}