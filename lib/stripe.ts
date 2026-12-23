import Stripe from "stripe";

let stripeClient: Stripe | null = null;

// Stripe CLI OAuth session tokens (oak_...) need the account and livemode headers.
function createClient(key: string): Stripe {
  const accountId = process.env.STRIPE_ACCOUNT_ID;
  if (key.startsWith("oak_") && accountId) {
    const base = Stripe.createFetchHttpClient();
    const livemode = process.env.STRIPE_LIVEMODE === "true" ? "true" : "false";
    return new Stripe(key, {
      stripeAccount: accountId,
      httpClient: {
        getClientName: () => base.getClientName(),
        makeRequest: (host, port, path, method, headers, requestData, protocol, timeout) =>
          base.makeRequest(
            host,
            port,
            path,
            method,
            { ...headers, "Stripe-Livemode": livemode },
            requestData,
            protocol,
            timeout,
          ),
      },
    });
  }
  return new Stripe(key);
}

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  stripeClient ??= createClient(key);
  return stripeClient;
}
