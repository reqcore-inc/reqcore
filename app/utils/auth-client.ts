import { createAuthClient } from "better-auth/vue";
import {
  organizationClient,
  inferAdditionalFields,
} from "better-auth/client/plugins";
import { ssoClient } from "@better-auth/sso/client";
import { stripeClient } from "@better-auth/stripe/client";
import { ac, roles } from "~~/shared/permissions";

export const authClient = createAuthClient({
  plugins: [
    // Mirrors `user.additionalFields` in server/utils/auth.ts so
    // `session.user.country`, `signUp.email({ country })` and
    // `updateUser({ country })` are typed.
    inferAdditionalFields({
      user: {
        country: { type: "string", required: false },
      },
    }),
    organizationClient({
      ac,
      roles,
    }),
    ssoClient(),
    // Always registered on the client; the subscription endpoints return errors
    // when the server hasn't enabled billing (no STRIPE_SECRET_KEY).
    stripeClient({ subscription: true }),
  ],
});
