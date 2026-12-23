'use client';

import { Component, type ReactNode } from 'react';
import { Card } from '../kit/Card';
import { FailNote } from '../kit/States';

interface Props {
    name: string;
    /** What it is drawn from, as text: set up differently, it is tried again. */
    of: string;
    children: ReactNode;
}
interface State {
    of: string;
    broken: boolean;
}

/** Around every dashlet: one that breaks says so in its own card and leaves the rest of the board alone. */
export class DashletBoundary extends Component<Props, State> {
    state: State = { of: this.props.of, broken: false };

    static getDerivedStateFromError = (): Partial<State> => ({ broken: true });
    static getDerivedStateFromProps = ({ of }: Props, state: State): State | null => (of === state.of ? null : { of, broken: false });

    render() {
        if (!this.state.broken) return this.props.children;
        return (
            <Card title={this.props.name}>
                <FailNote onRetry={() => this.setState({ broken: false })}>Couldn’t show this dashlet.</FailNote>
            </Card>
        );
    }
}
