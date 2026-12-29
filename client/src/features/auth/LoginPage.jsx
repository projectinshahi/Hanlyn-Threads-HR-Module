/** Part A. message: why the user was signed out, or ''. Call onSignedIn() after POST /auth/login succeeds. */
export function LoginPage({ message }) { return <div className="boot"><div style={{ textAlign: 'center' }}><b>Sign in</b><p>{message || 'Part A builds this screen in phase 1.'}</p></div></div>; }
