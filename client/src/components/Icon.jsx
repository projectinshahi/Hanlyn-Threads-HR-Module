import { ICONS } from './iconPaths.js';
/** <Icon n="users" /> — names are the keys of iconPaths.js */
export const Icon = ({ n, spin, style }) => <svg className={`i${spin ? ' spin' : ''}`} viewBox="0 0 24 24" aria-hidden="true" style={style} dangerouslySetInnerHTML={{ __html: ICONS[n] || '' }} />;
