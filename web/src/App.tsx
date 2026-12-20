import Dashboard from './pages/Dashboard';
import CivilianPage from './pages/CivilianPage';
import HeroPage from './pages/HeroPage';

export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/civilian') return <CivilianPage />;
  if (path === '/hero') return <HeroPage />;
  if (path === '/' || path === '/director') return <Dashboard />;
  return <Dashboard />;
}
