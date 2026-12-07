import { QueryClient } from '@tanstack/react-query';

// The retry rules by error type arrive with the API client (E2-02).
export const queryClient = new QueryClient();
