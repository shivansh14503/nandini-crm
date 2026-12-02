"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import NextLink from 'next/link';
import {
    Box,
    TextField,
    Button,
    Typography,
    InputAdornment,
    IconButton,
    CircularProgress,
    Link,
    Alert,
} from '@mui/material';
import {
    PersonOutlined as PersonOutlineIcon,
    LockOutlined as LockOutlinedIcon,
    Visibility as VisibilityIcon,
    VisibilityOff as VisibilityOffIcon,
    MarkEmailReadOutlined as MarkEmailReadOutlinedIcon,
} from '@mui/icons-material';
import { useAuth, PasswordExpiredError, SESSION_EXPIRED_KEY } from '../../context/AuthContext';
import { ROUTES } from '@/config/constants';
import { ErrorAlert } from '../common/ErrorAlert';
import { AppToast } from '../common/AppToast';
import { FIELD_MAX_LENGTH } from '../forms/fieldSizing';
import { authService } from '@/services/auth.service';

const PASSWORD_MAX_LENGTH = 128;

export function LoginForm() {
    const router = useRouter();
    const { login } = useAuth();

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sessionExpired, setSessionExpired] = useState(false);
    const [resetSending, setResetSending] = useState(false);
    const [resetSent, setResetSent] = useState<string | null>(null);

    // Set by AuthContext when a previously signed-in user's session check fails on reload.
    useEffect(() => {
        try {
            if (window.sessionStorage.getItem(SESSION_EXPIRED_KEY)) {
                window.sessionStorage.removeItem(SESSION_EXPIRED_KEY);
                // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is only readable after hydration
                setSessionExpired(true);
            }
        } catch {
            // Storage unavailable: skip the notice.
        }
    }, []);

    const handleTogglePassword = () => {
        setShowPassword((prev) => !prev);
    };

    /**
     * "Forgot password?": with a username typed, emails the reset link to that account's company email right here and
     * shows the API's answer ("If this account exists, we’ve emailed a reset link to a***@company.com"). With the
     * username empty, the link goes on to the Forgot password page, which asks for it.
     */
    const handleForgotPassword = async (e: React.MouseEvent<HTMLAnchorElement>) => {
        const trimmedUsername = username.trim();
        if (!trimmedUsername) return;
        e.preventDefault();
        if (resetSending) return;
        setError(null);
        setResetSent(null);
        setResetSending(true);
        try {
            const message = await authService.requestPasswordReset(trimmedUsername);
            setResetSent(message || 'If this account exists, we’ve emailed a reset link to its company email.');
        } catch (err: unknown) {
            setError(err instanceof Error && err.message ? err.message : 'Could not send the reset link. Please try again.');
        } finally {
            setResetSending(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError(null);

        const trimmedUsername = username.trim();
        if (!trimmedUsername) {
            setError('Username is required.');
            return;
        }
        if (!password) {
            setError('Password is required.');
            return;
        }

        setLoading(true);
        try {
            await login({ username: trimmedUsername, password });
            router.push(ROUTES.DASHBOARD);
        } catch (err: unknown) {
            // Expired password: choose a new one on the set-password page, which then signs in.
            if (err instanceof PasswordExpiredError) {
                router.replace(ROUTES.SET_PASSWORD(err.setPasswordToken));
                return;
            }
            const message = err instanceof Error ? err.message : 'Login failed. Please try again.';
            setError(message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Box component="form" onSubmit={handleSubmit} noValidate>
            <AppToast
                open={sessionExpired}
                message="Your session has expired. Please log in again."
                severity="warning"
                autoHideDuration={8000}
                onClose={() => setSessionExpired(false)}
            />
            <ErrorAlert id="login-error-alert" error={error} onClose={() => setError(null)} />
            {resetSent && (
                <Alert
                    id="forgot-password-sent"
                    role="status"
                    aria-live="polite"
                    icon={<MarkEmailReadOutlinedIcon fontSize="inherit" />}
                    onClose={() => setResetSent(null)}
                    sx={{
                        mb: 2.5,
                        borderRadius: '10px',
                        fontSize: '13px',
                        lineHeight: 1.6,
                        overflowWrap: 'anywhere',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--mui-palette-text-primary)',
                        '& .MuiAlert-icon': { color: 'var(--crm-text-blue-600)' },
                        '& .MuiAlert-action .MuiIconButton-root': {
                            color: 'var(--mui-palette-text-secondary)',
                            '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'transparent' },
                        },
                    }}
                >
                    {resetSent}
                </Alert>
            )}

            {/* Username Input */}
            <Box sx={{ mb: 2.5 }}>
                <Typography
                    sx={{
                        fontSize: '13px',
                        fontWeight: 600,
                        color: 'var(--crm-slate-600)',
                        mb: 0.75,
                        letterSpacing: '0.1px',
                    }}
                >
                    User Name
                </Typography>
                <TextField
                    id="username"
                    fullWidth
                    placeholder="Enter your CRM username"
                    value={username}
                    onChange={(e) => {
                        setUsername(e.target.value);
                        setResetSent(null);
                    }}
                    autoComplete="username"
                    disabled={loading}
                    slotProps={{
                        htmlInput: { maxLength: FIELD_MAX_LENGTH.email },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <PersonOutlineIcon sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '20px' }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                    sx={{
                        '& .MuiOutlinedInput-root': {
                            borderRadius: '10px',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            fontSize: '14px',
                            '& fieldset': { borderColor: 'var(--mui-palette-border-main)' },
                            '&:hover fieldset': { borderColor: 'primary.main' },
                            '&.Mui-focused fieldset': {
                                borderColor: 'primary.main',
                                borderWidth: '1.5px',
                            },
                        },
                        '& .MuiInputBase-input': {
                            color: 'var(--mui-palette-text-primary)',
                            py: '12px',
                            '&::placeholder': { color: 'var(--mui-palette-text-muted)', opacity: 1 },
                        },
                    }}
                />
            </Box>

            {/* Password Input */}
            <Box sx={{ mb: 3 }}>
                <Box
                    sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        mb: 0.75,
                    }}
                >
                    <Typography
                        sx={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color: 'var(--crm-slate-600)',
                            letterSpacing: '0.1px',
                        }}
                    >
                        Password
                    </Typography>
                    <Link
                        id="forgot-password-link"
                        component={NextLink}
                        // Out of the Tab order so Tab goes username → password → Sign In; still clickable / tappable.
                        tabIndex={-1}
                        href={ROUTES.FORGOT_PASSWORD}
                        onClick={handleForgotPassword}
                        aria-disabled={resetSending || undefined}
                        underline="hover"
                        sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.75,
                            fontSize: '13px',
                            color: 'var(--crm-text-blue-600)',
                            fontWeight: 500,
                            cursor: 'pointer',
                            // A comfortable tap target on phones without moving the label row.
                            py: 0.5,
                            '&:hover': { color: 'var(--crm-text-blue-700)' },
                        }}
                    >
                        {resetSending && <CircularProgress size={12} color="inherit" />}
                        {resetSending ? 'Sending link…' : 'Forgot password?'}
                    </Link>
                </Box>
                <TextField
                    id="password"
                    fullWidth
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    disabled={loading}
                    slotProps={{
                        htmlInput: { maxLength: PASSWORD_MAX_LENGTH },
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <LockOutlinedIcon sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '20px' }} />
                                </InputAdornment>
                            ),
                            endAdornment: (
                                <InputAdornment position="end">
                                    <IconButton
                                        id="toggle-password-visibility"
                                        aria-label="toggle password visibility"
                                        // Out of the Tab order: Tab goes from the password straight to Sign in.
                                        tabIndex={-1}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={handleTogglePassword}
                                        edge="end"
                                        sx={{
                                            color: 'var(--mui-palette-text-muted)',
                                            '&:hover': { color: 'primary.main' },
                                            transition: 'color 0.2s',
                                        }}
                                    >
                                        {showPassword ? (
                                            <VisibilityOffIcon sx={{ fontSize: '20px' }} />
                                        ) : (
                                            <VisibilityIcon sx={{ fontSize: '20px' }} />
                                        )}
                                    </IconButton>
                                </InputAdornment>
                            ),
                        },
                    }}
                    sx={{
                        '& .MuiOutlinedInput-root': {
                            borderRadius: '10px',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            fontSize: '14px',
                            '& fieldset': { borderColor: 'var(--mui-palette-border-main)' },
                            '&:hover fieldset': { borderColor: 'primary.main' },
                            '&.Mui-focused fieldset': {
                                borderColor: 'primary.main',
                                borderWidth: '1.5px',
                            },
                        },
                        '& .MuiInputBase-input': {
                            color: 'var(--mui-palette-text-primary)',
                            py: '12px',
                            '&::placeholder': { color: 'var(--mui-palette-text-muted)', opacity: 1 },
                        },
                    }}
                />
            </Box>

            {/* Submit Button */}
            <Button
                id="login-submit-btn"
                type="submit"
                fullWidth
                variant="contained"
                disabled={loading}
                sx={{
                    py: '12px',
                    borderRadius: '10px',
                    fontSize: '15px',
                    fontWeight: 600,
                    letterSpacing: '0.3px',
                    textTransform: 'none',
                    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                    boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.4)',
                    transition: 'all 0.25s ease',
                    '&:hover': {
                        background: 'linear-gradient(135deg, var(--crm-fill-blue-900) 0%, var(--crm-fill-blue-700) 100%)',
                        boxShadow: '0 6px 20px rgb(var(--crm-accent-rgb) / 0.5)',
                        transform: 'translateY(-1px)',
                    },
                    '&:active': {
                        transform: 'translateY(0px)',
                        boxShadow: '0 2px 8px rgb(var(--crm-accent-rgb) / 0.35)',
                    },
                    '&.Mui-disabled': {
                        background: 'var(--crm-slate-300)',
                        boxShadow: 'none',
                    },
                }}
            >
                {loading ? <CircularProgress size={22} sx={{ color: '#fff' }} /> : 'Sign In'}
            </Button>
        </Box>
    );
}
