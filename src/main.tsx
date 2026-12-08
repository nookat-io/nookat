import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { leaveCaughtErrorsToTheirBoundary } from './components/errors';
import './index.css';

createRoot(document.getElementById('root')!, {
  onCaughtError: leaveCaughtErrorsToTheirBoundary,
}).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
