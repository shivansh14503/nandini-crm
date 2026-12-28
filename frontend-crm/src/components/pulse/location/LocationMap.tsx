'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Box } from '@mui/material';
import { userInitials } from '@/components/common/UserAvatar';
import { dash, tint, type Sx } from '@/components/dashboards/kit/dash';
import { photoSrc } from '@/services/profile.service';
import type { LocationPlace } from '@/types/pulseLocation.types';
import { groupNear } from './groupNear';

export interface MapPerson {
    username: string;
    name: string;
    photoUrl: string | null;
    place: LocationPlace;
    /** Not from a moment ago. */
    old: boolean;
}

export interface LocationMapProps {
    people: readonly MapPerson[];
    /** One person's places on a day, in order, in place of everybody's last ones. */
    trail: readonly LocationPlace[] | null;
    /** The map moves to show everything whenever this changes, and stays where the viewer moved it otherwise. */
    view: string;
    onPick: (username: string) => void;
    sx?: Sx;
}

/** Map pictures: OpenStreetMap's own by default. NEXT_PUBLIC_MAP_TILE_URL names another server. */
const TILES = process.env.NEXT_PUBLIC_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const MAX_ZOOM = 19;
/** Closer than this a single place says less, not more. */
const CLOSE_ZOOM = 16;
const PIN = 36;
const INDIA: Leaflet.LatLngBoundsExpression = [
    [8, 68.5],
    [35.5, 97],
];

const at = ({ latitude, longitude }: LocationPlace): Leaflet.LatLngTuple => [latitude, longitude];

/** Text and pictures are set as such, never as HTML: names are what people typed. */
function pinOf({ name, photoUrl, old }: MapPerson): HTMLElement {
    const pin = document.createElement('div');
    pin.className = `crm-pin${old ? ' crm-pin-old' : ''}`;
    pin.textContent = userInitials(name);
    const src = photoSrc(photoUrl, PIN);
    if (src) {
        const photo = document.createElement('img');
        photo.src = src;
        photo.alt = '';
        photo.onerror = () => photo.remove();
        pin.append(photo);
    }
    return pin;
}

function countOf(group: readonly MapPerson[]): HTMLElement {
    const pin = document.createElement('div');
    pin.className = 'crm-pin crm-pin-many';
    pin.textContent = String(group.length);
    return pin;
}

function namesOf(group: readonly MapPerson[], onPick: (username: string) => void): HTMLElement {
    const list = document.createElement('div');
    list.className = 'crm-pin-names';
    for (const { username, name } of group) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.onclick = () => onPick(username);
        list.append(button);
    }
    return list;
}

interface Drawn {
    leaflet: typeof Leaflet;
    map: Leaflet.Map;
    marks: Leaflet.LayerGroup;
}

/** The map of Pulse › Location. Leaflet draws it outside React: it is loaded once the map is shown, as it needs a window. */
export function LocationMap({ people, trail, view, onPick, sx }: LocationMapProps) {
    const box = useRef<HTMLDivElement>(null);
    const [drawn, setDrawn] = useState<Drawn | null>(null);

    useEffect(() => {
        let map: Leaflet.Map | null = null;
        let gone = false;
        let resized: ResizeObserver | null = null;
        void import('leaflet').then((leaflet) => {
            if (gone || !box.current) return;
            const made = leaflet.map(box.current, { zoomControl: true, maxZoom: MAX_ZOOM }).fitBounds(INDIA);
            leaflet.tileLayer(TILES, { attribution: CREDIT, maxZoom: MAX_ZOOM }).addTo(made);
            resized = new ResizeObserver(() => made.invalidateSize());
            resized.observe(box.current);
            map = made;
            setDrawn({ leaflet, map: made, marks: leaflet.layerGroup().addTo(made) });
        });
        return () => {
            gone = true;
            resized?.disconnect();
            map?.remove();
            setDrawn(null);
        };
    }, []);

    const drawPeople = ({ leaflet, map, marks }: Drawn) => {
        const icon = (html: HTMLElement) => leaflet.divIcon({ html, className: '', iconSize: [PIN, PIN] });
        for (const group of groupNear(people, ({ place }) => map.latLngToLayerPoint(at(place)), PIN)) {
            const [first] = group;
            if (group.length === 1) {
                leaflet.marker(at(first.place), { icon: icon(pinOf(first)), title: first.name, alt: first.name }).on('click', () => onPick(first.username)).addTo(marks);
                continue;
            }
            const label = `${group.length} people: ${group.map(({ name }) => name).join(', ')}`;
            const marker = leaflet.marker(at(first.place), { icon: icon(countOf(group)), title: label, alt: label }).addTo(marks);
            const apart = groupNear(group, ({ place }) => map.project(at(place), MAX_ZOOM), PIN).length > 1;
            if (apart) marker.on('click', () => map.fitBounds(leaflet.latLngBounds(group.map(({ place }) => at(place))), { padding: [60, 60] }));
            else marker.bindPopup(namesOf(group, onPick), { closeButton: false, offset: [0, -PIN / 3] });
        }
    };

    const drawTrail = ({ leaflet, marks }: Drawn, places: readonly LocationPlace[]) => {
        if (places.length > 1) leaflet.polyline(places.map(at), { className: 'crm-trail', weight: 3 }).addTo(marks);
        places.forEach((place, index) => {
            const last = index === places.length - 1;
            if (last) leaflet.circle(at(place), { radius: place.accuracy, className: 'crm-around', weight: 1 }).addTo(marks);
            leaflet.circleMarker(at(place), { radius: last ? 8 : 5, className: last ? 'crm-spot crm-spot-last' : 'crm-spot', weight: 2 }).addTo(marks);
        });
    };

    const draw = useEffectEvent((on: Drawn) => {
        on.marks.clearLayers();
        if (trail) drawTrail(on, trail);
        else drawPeople(on);
    });

    useEffect(() => {
        if (drawn) draw(drawn);
    }, [drawn, people, trail]);

    // People apart at one zoom cover each other at another.
    useEffect(() => {
        if (!drawn) return;
        const again = () => draw(drawn);
        drawn.map.on('zoomend', again);
        return () => {
            drawn.map.off('zoomend', again);
        };
    }, [drawn]);

    const places = trail ?? people.map(({ place }) => place);
    const shown = places.length > 0;
    const show = useEffectEvent(({ leaflet, map }: Drawn) => {
        map.fitBounds(leaflet.latLngBounds(places.map(at)), { padding: [48, 48], maxZoom: CLOSE_ZOOM });
    });
    useEffect(() => {
        if (drawn && shown) show(drawn);
    }, [drawn, shown, view]);

    return <Box ref={box} role="region" aria-label="Map" sx={{ ...mapSx, ...sx }} />;
}

const mapSx: Sx = {
    // Under the menu bar and its lists: Leaflet's own layers go up to 1000.
    isolation: 'isolate',
    zIndex: 0,
    minWidth: 0,
    backgroundColor: dash.soft,
    font: 'inherit',
    '.dark & .leaflet-tile-pane': { filter: 'invert(1) hue-rotate(180deg) brightness(.92) contrast(.88)' },
    '& .crm-pin': {
        position: 'relative',
        width: PIN,
        height: PIN,
        boxSizing: 'border-box',
        display: 'grid',
        placeItems: 'center',
        overflow: 'hidden',
        borderRadius: '50%',
        border: `2px solid ${dash.card}`,
        boxShadow: dash.shadowPop,
        background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
        color: '#ffffff',
        fontSize: '0.75rem',
        fontWeight: 700,
        '& img': { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' },
    },
    '& .crm-pin-old': { filter: 'grayscale(.85)', opacity: 0.8, borderStyle: 'dashed' },
    '& .crm-pin-many': { background: dash.card, border: '2px solid var(--crm-fill-blue-600)', color: dash.ink, fontSize: '0.875rem' },
    '& .leaflet-marker-icon:focus-visible': { outline: `3px solid ${tint(dash.accent, 70)}`, borderRadius: '50%' },
    '& .crm-pin-names': { display: 'grid', maxHeight: 220, overflowY: 'auto', '& button': { appearance: 'none', border: 0, background: 'none', font: 'inherit', fontSize: '0.8125rem', fontWeight: 600, color: dash.ink, textAlign: 'left', cursor: 'pointer', minHeight: 32, px: '8px', borderRadius: '6px', '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', outline: 'none' }, '@media (pointer: coarse)': { minHeight: 40 } } },
    '& .leaflet-popup-content': { m: '6px' },
    '& .leaflet-popup-content-wrapper, & .leaflet-popup-tip': { backgroundColor: dash.card, color: dash.ink, boxShadow: dash.shadowPop },
    '& .crm-trail': { stroke: dash.accent, strokeOpacity: 0.55 },
    '& .crm-spot': { stroke: dash.card, fill: dash.accent, fillOpacity: 0.75 },
    '& .crm-spot-last': { fillOpacity: 1 },
    '& .crm-around': { stroke: dash.accent, strokeOpacity: 0.4, fill: dash.accent, fillOpacity: 0.1 },
    '& .leaflet-bar a': { backgroundColor: dash.card, color: dash.ink2, borderColor: dash.line, '&:hover, &:focus': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' }, '&.leaflet-disabled': { backgroundColor: dash.soft, color: dash.muted } },
    '& .leaflet-control-attribution': { fontSize: '0.6875rem', backgroundColor: `color-mix(in srgb, ${dash.card} 85%, transparent)`, color: dash.ink2, '& a': { color: 'var(--crm-text-blue-700)' } },
};
