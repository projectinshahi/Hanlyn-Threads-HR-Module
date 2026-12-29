/**
 * One modal at a time, as in the prototype. Opening another replaces it.
 *   const modal = useModal();
 *   modal.open(<EditThing id={id} />);            // EditThing renders <Modal title=… footer=…>
 *   modal.confirm({ title, text, okLabel, danger, onOk })
 *   modal.close()
 */
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, Icon } from './ui.jsx';

const Ctx = createContext(null);
export const useModal = () => useContext(Ctx);

export function ModalProvider({ children }) {
  const [node, setNode] = useState(null); // { key, el }
  const { pathname } = useLocation();
  const value = useMemo(() => {
    let key = 0; const close = () => setNode(null); const open = (el) => setNode({ key: ++key, el });
    return { open, close, confirm: (p) => open(<Confirm {...p} />) };
  }, []);
  useEffect(() => { setNode(null); }, [pathname]);
  return <Ctx.Provider value={value}>{children}{node && <div key={node.key} style={{ display: 'contents' }}>{node.el}</div>}</Ctx.Provider>;
}

/** size: '' (640px) | 'w' (900px) | 'n' (440px). With onSubmit the body and footer sit in a <form>. */
export function Modal({ title, size = '', footer, onSubmit, children }) {
  const { close } = useModal(); const box = useRef(null); const id = useId();
  useEffect(() => {
    const before = document.activeElement; const el = box.current;
    (el.querySelector('.mb2 input:not([type=hidden]):not(:disabled),.mb2 select:not(:disabled),.mb2 textarea:not(:disabled)') || el).focus();
    const key = (e) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')];
      if (!f.length) return;
      if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === el)) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (before?.isConnected) before.focus(); };
  }, [close]);
  const Box = onSubmit ? 'form' : 'div';
  return <div className="mback" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <Box ref={box} className={`modal ${size}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} {...(onSubmit ? { noValidate: true, onSubmit: (e) => { e.preventDefault(); onSubmit(e); } } : {})}>
      <div className="mh"><h3 id={id}>{title}</h3><button type="button" className="ibtn x" onClick={close} aria-label="Close"><Icon n="x" /></button></div>
      <div className="mb2">{children}</div>{footer && <div className="mf">{footer}</div>}
    </Box></div>;
}

function Confirm({ title, text, okLabel = 'OK', danger = true, onOk }) {
  const { close } = useModal();
  return <Modal title={title} size="n" footer={<><Button onClick={close}>Cancel</Button><Button kind={danger ? 'dan' : 'pri'} onClick={() => { close(); onOk(); }}>{okLabel}</Button></>}><p style={{ margin: 0, color: 'var(--ink2)' }}>{text}</p></Modal>;
}
