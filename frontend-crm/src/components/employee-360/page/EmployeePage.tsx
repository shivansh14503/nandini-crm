'use client';

import { useEffect, useRef, useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Box } from '@mui/material';
import { AppBreadcrumbsBar } from '@/components/common/AppBreadcrumbsBar';
import { AppToast } from '@/components/common/AppToast';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import { surface, type Sx } from '@/components/dashboards/kit/dash';
import { failureText } from '@/components/dashboards/kit/failureText';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { PulseShell } from '@/components/pulse/PulseShell';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useEmployee360, useRemindEmployee } from '@/hooks/queries/useEmployee360';
import { ApiClientError } from '@/services/apiClient';
import type { Employee360Dto, LoadReasonKind } from '@/types/employee360.types';
import { firstName } from '../words';
import { AwayCard } from './AwayCard';
import { CustomersCard } from './CustomersCard';
import { DealsCard } from './DealsCard';
import { ActivityCard, DoneCard } from './DoneCards';
import { GoalsCard, hasGoals } from './GoalsCard';
import { LoadCard } from './LoadCard';
import { OpenWorkCard, type WorkView } from './OpenWorkCard';
import { PersonHeader } from './PersonHeader';
import { ProductsCard, TopicsCard } from './SkillCards';

const GAP = { xs: '12px', md: '14px' } as const;
/** Cards side by side, as high as each other; on a narrow screen one under the other. */
const rowSx: Sx = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: GAP };
/** The same with two thirds for the first. */
const wideRowSx: Sx = { ...rowSx, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(0, 1fr)' } };
/** Two to four cards: as many side by side as there is room for. */
const cardsSx: Sx = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(auto-fit, minmax(330px, 1fr))' }, gap: GAP };
/** Where `ROUTES.EMPLOYEE_AWAY` leads. */
const AWAY = 'away';
/** Scrolled to from a reason: clear of the menu bar. */
const spotSx: Sx = { scrollMarginTop: '90px' };

const Refused = ({ Icon, children }: { Icon: SvgIconComponent; children: string }) => <EmptyNote Icon={Icon} title={children} sx={surface} />;

/** One person on one page (CRM-745): how much they have to do, what it is, how their customers are, and what they got done. `username` null: the user's own. */
export function EmployeePage({ username }: { username: string | null }) {
    const { user } = useAuth();
    const hasList = Boolean(user?.access?.employees);
    const { data, error, refetch } = useEmployee360(username);
    const name = data?.person.name ?? username;
    const crumbs = username ? [{ label: 'Home' }, { label: 'Employees', href: hasList ? ROUTES.EMPLOYEES : undefined }, { label: name ?? '' }] : [{ label: 'Home' }, { label: 'My 360' }];

    const body = () => {
        if (error instanceof ApiClientError && (error.status === 403 || error.status === 404)) return <Refused Icon={LockOutlinedIcon}>{error.message}</Refused>;
        if (error && !data) return <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read the page.')}</FailNote>;
        if (!data) {
            return (
                <>
                    <GhostCard height={86} />
                    <GhostCard height={150} />
                    <Box sx={rowSx}>
                        <GhostCard rows={6} />
                        <GhostCard rows={6} />
                    </Box>
                </>
            );
        }
        return (
            <>
                {error && <FailNote onRetry={() => void refetch()}>Couldn’t refresh. These are the numbers from before.</FailNote>}
                <Loaded key={data.person.username} data={data} hasList={hasList} />
            </>
        );
    };

    return (
        <PulseShell>
            <AppBreadcrumbsBar items={crumbs} sx={{ mb: 0 }} />
            {body()}
        </PulseShell>
    );
}

function Loaded({ data, hasList }: { data: Employee360Dto; hasList: boolean }) {
    const { person, self, customers, deals, products, solved, activity } = data;
    const [view, setView] = useState<WorkView>('all');
    const [said, setSaid] = useState<string | null>(null);
    const remind = useRemindEmployee(person.username);
    const work = useRef<HTMLDivElement>(null);
    const theirs = useRef<HTMLDivElement>(null);
    const away = useRef<HTMLDivElement>(null);
    const still = useReducedMotion();

    // A link to it (#away) comes before there is anything to scroll to.
    useEffect(() => {
        if (window.location.hash === `#${AWAY}`) away.current?.scrollIntoView();
    }, []);

    const onReason = (kind: LoadReasonKind) => {
        const spot = kind === 'away' ? away : kind === 'risk' || kind === 'alone' ? theirs : work;
        if (spot === work) setView(kind === 'late' ? 'late' : 'all');
        spot.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    };

    const done = !self && activity ? <ActivityCard data={data} /> : <DoneCard data={data} />;
    const goals = hasGoals(data);
    // Beside the customers; without any it is the first of the smaller cards.
    const next = goals ? <GoalsCard data={data} /> : done;
    const hasCustomers = customers !== null && customers.rows.length > 0;
    return (
        <>
            <PersonHeader data={data} hasList={hasList} onSaid={setSaid} />
            <LoadCard data={data} onReason={onReason} />
            <Box sx={rowSx}>
                <Box ref={work} sx={{ display: 'flex', minWidth: 0, ...spotSx }}>
                    <OpenWorkCard
                        data={data}
                        view={view}
                        onView={setView}
                        sending={remind.isPending ? remind.variables.id : null}
                        onRemind={({ module, id }) => remind.mutate({ module, id }, { onSuccess: () => setSaid(`Reminded ${firstName(person.name)}`) })}
                    />
                </Box>
                <Box ref={away} id={AWAY} sx={{ display: 'flex', minWidth: 0, ...spotSx }}>
                    <AwayCard data={data} />
                </Box>
            </Box>
            {hasCustomers && (
                <Box ref={theirs} sx={{ ...(customers.by === 'owner' ? wideRowSx : rowSx), ...spotSx }}>
                    <CustomersCard data={data} />
                    {next}
                </Box>
            )}
            <Box sx={cardsSx}>
                {!hasCustomers && next}
                {deals && <DealsCard deals={deals} />}
                {products && products.length > 0 && <ProductsCard products={products} />}
                {solved && solved.topics.length > 0 && <TopicsCard topics={solved.topics} />}
                {goals && done}
            </Box>
            <AppToast open={said !== null} message={said ?? ''} onClose={() => setSaid(null)} />
            <AppToast open={remind.isError} severity="error" message={failureText(remind.error, 'Couldn’t send the reminder. Try again.')} onClose={remind.reset} />
        </>
    );
}
