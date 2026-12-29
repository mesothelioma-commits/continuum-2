// What is left when a page stops working: what happened in plain words, and two ways on. Nothing here asks the server.
import { Component, type ReactNode } from 'react';
import { SAFE, endSafe, startSafe } from './safe.ts';

export class Fallback extends Component<{ children: ReactNode }, { down: boolean }> {
    override state = { down: false };
    static getDerivedStateFromError() { return { down: true }; }
    override render() {
        return this.state.down ? (
            <main className="page">
                <h1>This page stopped working</h1>
                <p role="alert">Your stories are on the server. Drafts can be restored if this device had room to save them.</p>
                <div className="row"><button type="button" className="primary" onClick={() => location.reload()}>Load it again</button>{!SAFE && <button type="button" onClick={startSafe}>Start with the standard look</button>}</div>
                {!SAFE && <p className="muted">If it stops again, the standard look leaves out your colours, voices, keys and picture views until you end it. They are not deleted.</p>}
            </main>
        ) : this.props.children;
    }
}
export const SafeBar = () => (SAFE ? <div className="safe-bar"><p>Safe start: the standard look, no picture views. What you chose is kept.</p><button type="button" className="quiet" onClick={endSafe}>End it</button></div> : null);
