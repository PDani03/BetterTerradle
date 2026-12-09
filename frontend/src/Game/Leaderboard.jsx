import { Button, Row, Col } from "react-bootstrap"

export default function Leaderboard({userParam}) {
    return (
        <>
            <h1>Leaderboards</h1>
            <Row>
                <Col><Button>Most games</Button></Col>
                <Col><Button>Best average guesses</Button></Col>
                <Col><Button>Best average time</Button></Col>
                <Col><Button>Least guesses today</Button></Col>
                <Col><Button>Least time today</Button></Col>
            </Row>
        </>
    )
}