import { NavLink } from 'react-router-dom'

export default function Navbar() {
  return (
    <nav className="navbar">
      <span className="navbar-brand">📄 DocProcessor</span>
      <NavLink to="/documents" className={({ isActive }) => isActive ? 'active' : ''}>
        Dashboard
      </NavLink>
      <NavLink to="/upload" className={({ isActive }) => isActive ? 'active' : ''}>
        Upload
      </NavLink>
    </nav>
  )
}
