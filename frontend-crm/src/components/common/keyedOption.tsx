import React from 'react';

type OptionProps = React.HTMLAttributes<HTMLLIElement> & { key?: React.Key };

/** An Autocomplete row's props without the label-based `key` MUI puts in them, for a row keyed by the option's id. */
export function withoutKey(props: OptionProps): React.HTMLAttributes<HTMLLIElement> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { key, ...rest } = props;
    return rest;
}

/**
 * One Autocomplete list row keyed by the option's id instead of its label, for `renderOption`:
 * `renderOption={(props, f) => keyedOption(props, f.key, f.label)}`. MUI keys rows by `getOptionLabel` by default, so
 * two options that read alike (two users with the same name, two fields named "Country") log "Encountered two children
 * with the same key". Use it on every picker whose labels may repeat; a custom row spreads `withoutKey(props)` and
 * sets `key` itself.
 */
export function keyedOption(props: OptionProps, id: string | number, label: React.ReactNode) {
    return (
        <li key={id} {...withoutKey(props)}>
            {label}
        </li>
    );
}
