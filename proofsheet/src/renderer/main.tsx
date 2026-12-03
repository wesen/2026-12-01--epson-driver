import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { App } from './components/App';
import { saveNow, store } from './boot';
import { openWorkspace } from './store/thunks/app';
import './styles.css';

window.proofsheet.onClosing(saveNow);
void window.proofsheet.workspaceCurrent().then(n => store.dispatch(openWorkspace(n)));
createRoot(document.getElementById('root')!).render(<StrictMode><Provider store={store}><App /></Provider></StrictMode>);
