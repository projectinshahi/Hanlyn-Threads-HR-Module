import { Component, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Card, Empty, Loading, PageHead } from '../components/index.js';
import { ModalProvider } from '../components/Modal.jsx';
import { Toasts } from '../components/Toast.jsx';
import { LoginPage } from '../features/auth/LoginPage.jsx';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage.jsx';
import { AppProvider, useApp } from './AppContext.jsx';
import { Shell } from './Shell.jsx';
import { PAGES, canOpen, homePath } from './pages.js';

export function App() {
  return <><AppProvider login={LoginPage} changePassword={ChangePasswordPage}><ModalProvider><Shell><Boundary><Pages /></Boundary></Shell></ModalProvider></AppProvider><Toasts /></>;
}
function Pages() {
  const { can } = useApp();
  return <Suspense fallback={<Loading />}><Routes>
    <Route path="/" element={<Navigate to={homePath(can)} replace />} />
    {PAGES.map((p) => <Route key={p.path} path={p.path} element={<Guard page={p} />} />)}
    <Route path="*" element={<><PageHead title="Page not found" /><Card><Empty title="There is no page here" text="Pick a screen from the menu." /></Card></>} />
  </Routes></Suspense>;
}
function Guard({ page }) {
  const { can, role } = useApp();
  if (canOpen(page, can)) return <page.Component />;
  return <><PageHead title="Access restricted" /><Card><Empty icon="lock" title="You don’t have access to this screen" text={`Your role (${role}) cannot open ${page.path === '/employees/:id' ? 'employee profiles' : page.title}. Ask a Super Admin to update permissions.`} /></Card></>;
}

/** Keeps the menu usable when one page crashes. */
function Boundary({ children }) { return <Catch key={useLocation().pathname}>{children}</Catch>; }
class Catch extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() { return this.state.error ? <Card><Empty icon="warn" title="Something went wrong on this page" text={this.state.error.message} /></Card> : this.props.children; }
}
