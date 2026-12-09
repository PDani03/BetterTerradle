import { useState } from 'react'
import './App.css'
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"

import AdminHome from './Admin/AdminHome'
import UserHome from './User/UserHome'
import Daily from './Game/Daily'
import Login from './Guest/Login'
import Register from './Guest/Register'
import AdminNavbar from './Admin/AdminNavbar'
import UserNavbar from './User/UserNavbar'
import GuestNavbar from './Guest/GuestNavbar'
import UpdateUser from './User/UpdateUser'
import ModifyUsers from './Admin/ModifyUsers'
import Random from './Game/Random'
import History from './Game/History'
import Leaderboard from './Game/Leaderboard'
import SetToday from './Admin/SetToday'
import Trial from './Admin/Trial'


function App() {
  const [user, setUser] = useState(()=>{
    const savedUser = localStorage.getItem("user")
    return savedUser ? JSON.parse(savedUser) : null
  })

  function logout(){
    localStorage.removeItem("user")
    localStorage.removeItem("token")
    setUser(null)
  }

  return (
    <>
      <BrowserRouter>
        {user ? (user.role === 1 ? <AdminNavbar logoutParam={logout} /> : <UserNavbar logoutParam={logout} />) : <GuestNavbar />}
        <Routes>

          {user
            ? user.role === 1
            ? <>{/* admin */}
              <Route path='/' element={<AdminHome userParam={user} />} />
              <Route path='/modifyUsers' element={<ModifyUsers />} />
              <Route path='/setToday' element={<SetToday />} />
              <Route path='/trial' element={<Trial />} />
            </>
            : <>{/* user */}
              <Route path='/' element={<Daily />} />
              <Route path='/profile' element={<UserHome userParam={user} />} />
              <Route path='/updateUser' element={<UpdateUser userParam={user} setUserParam={setUser} />} />
              <Route path='/random' element={<Random />} />
              <Route path='/history' element={<History userParam={user} />} />
              <Route path='/leaderboard' element={<Leaderboard userParam={user} />} />
            </>
            : <>{/* guest */}
              <Route path='/' element={<Daily />} />
              <Route path='/login' element={<Login setUserLogin={setUser} />} />
              <Route path='/register' element={<Register />} />
              <Route path='/random' element={<Random />} />
              <Route path='/leaderboard' element={<Leaderboard userParam={null} />} />
            </>
          }

          <Route path='*' element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </>
  )
}

export default App
