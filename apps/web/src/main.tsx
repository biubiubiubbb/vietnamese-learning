import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '@viet/shared/styles/global.css';
import './styles/design.css';
import './styles/translate.css';
import './styles/auth.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
