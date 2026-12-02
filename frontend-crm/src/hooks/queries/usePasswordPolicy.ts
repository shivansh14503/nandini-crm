import { useQuery } from '@tanstack/react-query';
import { authService } from '@/services/auth.service';
import { DEFAULT_PASSWORD_POLICY, publicPasswordPolicy, type PublicPasswordPolicy } from '@/utils/passwordPolicy';

export const PASSWORD_POLICY_QUERY_KEY = ['password-policy'] as const;

const BUILT_IN: PublicPasswordPolicy = publicPasswordPolicy({ ...DEFAULT_PASSWORD_POLICY, lockout: { ...DEFAULT_PASSWORD_POLICY.lockout } });

/**
 * The company's password rules (Admin › Password & Sign-in) for the checklist under a password field: GET
 * /api/auth/password-policy, public so the set-password page can read it before sign-in. Shows the built-in rules until
 * it loads (or if it can't); the API checks the real policy either way and answers 400 WEAK_PASSWORD.
 */
export function usePasswordPolicy(): PublicPasswordPolicy {
    const { data } = useQuery({
        queryKey: PASSWORD_POLICY_QUERY_KEY,
        queryFn: authService.getPasswordPolicy,
        staleTime: 5 * 60 * 1000,
        retry: 1,
    });
    return data ?? BUILT_IN;
}
