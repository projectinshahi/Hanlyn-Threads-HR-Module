import { Card, Empty, PageHead } from '../components/index.js';
/** Placeholder until the owner builds the page. Must be gone after phase 2. */
export const StubPage = ({ title, part }) => <><PageHead title={title} /><Card><Empty icon="layers" title="Not built yet" text={`Part ${part} builds this screen in phase 1.`} /></Card></>;
