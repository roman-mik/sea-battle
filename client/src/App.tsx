import { useCallback, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { Header } from './components/Header'
import { JoinPage } from './features/lobby/JoinPage'
import { HomePage } from './features/lobby/HomePage'
import { RoomPage } from './features/room/RoomPage'
import {
  clearRoomSession,
  readRoomSession,
  saveRoomSession,
  type RoomSession,
} from './lib/room-session'
import './App.css'

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}

function AppRoutes() {
  const navigate = useNavigate()
  const [stored, setStored] = useState(readRoomSession)

  const rememberRoom = useCallback((session: RoomSession) => {
    try {
      saveRoomSession(session)
      setStored({ session })
    } catch {
      setStored({
        session,
        error: 'Could not save this room in browser storage. Reload recovery may not work.',
      })
    }
  }, [])

  const forgetRoom = useCallback(() => {
    try {
      clearRoomSession()
      setStored({ session: null })
    } catch {
      setStored({
        session: null,
        error: 'Could not clear saved room data from browser storage.',
      })
    }
  }, [])

  return (
    <>
      {stored.error && (
        <div className="storage-warning" role="status">{stored.error}</div>
      )}
      <Routes>
        <Route
          path="/"
          element={
            <HomePage
              savedSession={stored.session}
              onCreated={(session) => {
                rememberRoom(session)
                navigate(`/room/${encodeURIComponent(session.roomId)}`)
              }}
              onJoin={() => navigate('/join')}
              onResume={() =>
                stored.session &&
                navigate(`/room/${encodeURIComponent(stored.session.roomId)}`)
              }
            />
          }
        />
        <Route
          path="/join"
          element={
            <JoinRoutePage
              onJoined={(session) => {
                rememberRoom(session)
                navigate(`/room/${encodeURIComponent(session.roomId)}`)
              }}
              onHome={() => navigate('/')}
            />
          }
        />
        <Route
          path="/join/:inviteCode"
          element={
            <JoinRoutePage
              onJoined={(session) => {
                rememberRoom(session)
                navigate(`/room/${encodeURIComponent(session.roomId)}`)
              }}
              onHome={() => navigate('/')}
            />
          }
        />
        <Route
          path="/room/:roomId"
          element={
            <RoomRoute
              session={stored.session}
              onHome={() => navigate('/')}
              onForget={forgetRoom}
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

function JoinRoutePage({
  onJoined,
  onHome,
}: {
  onJoined: (session: RoomSession) => void
  onHome: () => void
}) {
  const { inviteCode } = useParams()
  const [searchParams] = useSearchParams()
  return (
    <JoinPage
      route={{
        inviteCode: inviteCode ?? '',
        roomId: searchParams.get('roomId') ?? '',
      }}
      onJoined={onJoined}
      onHome={onHome}
    />
  )
}

function RoomRoute({
  session,
  onHome,
  onForget,
}: {
  session: RoomSession | null
  onHome: () => void
  onForget: () => void
}) {
  const { roomId = '' } = useParams()
  const roomSession = session?.roomId === roomId ? session : null
  if (roomSession) {
    return (
      <RoomPage
        session={roomSession}
        onHome={onHome}
        onForget={onForget}
      />
    )
  }

  return (
    <main className="shell">
      <Header onHome={onHome} />
      <section className="panel narrow">
        <h1>Room session not found</h1>
        <p>
          This browser does not have the credential for room {roomId}. Reopen
          the original invite or return home to create or join a room.
        </p>
        <button className="button primary" onClick={onHome}>
          Back to home
        </button>
      </section>
    </main>
  )
}

export default App
