import { createRoot } from 'react-dom/client';
import { DashboardApp } from './DashboardApp';
import './ui.css';

createRoot(document.getElementById('root')!).render(<DashboardApp mode="sidepanel" />);
