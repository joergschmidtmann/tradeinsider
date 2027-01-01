import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { stripe } from "@/lib/stripe";
import { POST } from "./route";

// Echte Signaturprüfung und echter supabase-js-Client; nur das Netz (fetch)
// und die Konsole sind ersetzt.
const WEBHOOK_SECRET = "whsec_test_only";
const SERVICE_KEY = "service-role-test-only";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const ENV = {
  STRIPE_SECRET_KEY: "sk_test_only",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  SUPABASE_URL: "https://db.example.test",
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
};
const originalEnv = { ...process.env };

let requests: { method: string; url: URL; body: Record<string, unknown> }[];
let logs: string[];

beforeEach(() => {
  Object.assign(process.env, ENV);
  requests = [];
  logs = [];
  const log = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  mock.method(console, "error", log);
  mock.method(console, "warn", log);
});

afterEach(() => {
  mock.restoreAll();
  for (const key of Object.keys(ENV)) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function mockDatabase(respond: () => Response) {
  mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      method: String(init?.method),
      url: new URL(input instanceof Request ? input.url : input),
      body: JSON.parse(String(init?.body)),
    });
    return respond();
  });
}

const rows = (...ids: string[]) => () => Response.json(ids.map((id) => ({ id })));
const unreachable = () => {
  throw new TypeError("fetch failed");
};

function send(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return POST(
    new Request("https://app.example.test/api/stripe/webhook", {
      method: "POST",
      body: payload,
      headers: { "stripe-signature": signature },
    }),
  );
}

const checkout = () =>
  send("checkout.session.completed", { client_reference_id: USER_ID, customer: "cus_1", subscription: "sub_1" });
const subscription = (event: "updated" | "deleted", status: string) =>
  send(`customer.subscription.${event}`, { id: "sub_1", customer: "cus_1", status });

test("checkout: setzt das Profil auf pro und antwortet mit 200", async () => {
  mockDatabase(rows(USER_ID));
  assert.equal((await checkout()).status, 200);
  assert.equal(requests.length, 1);
  const { method, url, body } = requests[0];
  assert.equal(method, "PATCH");
  assert.equal(url.pathname, "/rest/v1/profiles");
  assert.equal(url.searchParams.get("id"), `eq.${USER_ID}`);
  assert.equal(body.tier, "pro");
  assert.equal(body.stripe_customer_id, "cus_1");
  assert.equal(body.stripe_subscription_id, "sub_1");
  assert.deepEqual(logs, []);
});

test("checkout: kein passendes Profil ergibt 500", async () => {
  mockDatabase(rows());
  assert.equal((await checkout()).status, 500);
  assert.match(logs.join("\n"), /evt_1.*no profile/);
});

test("Datenbank nicht erreichbar ergibt bei jedem Ereignis 500", async () => {
  mockDatabase(unreachable);
  assert.equal((await checkout()).status, 500);
  assert.equal((await subscription("updated", "active")).status, 500);
  assert.equal((await subscription("deleted", "canceled")).status, 500);
  assert.equal(logs.length, 3);
});

test("Datenbankfehler: Log und Antwort enthalten weder Schlüssel noch Zeilenwerte", async () => {
  mockDatabase(() =>
    Response.json(
      { code: "23505", message: "duplicate key value", details: "Key (stripe_customer_id)=(cus_1) already exists.", hint: null },
      { status: 409 },
    ),
  );
  const response = await checkout();
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Webhook processing failed" });
  const output = logs.join("\n");
  assert.match(output, /evt_1.*23505.*duplicate key value/);
  for (const value of [SERVICE_KEY, WEBHOOK_SECRET, "sk_test_only", "cus_1", USER_ID]) {
    assert.ok(!output.includes(value));
  }
});

test("fehlende Supabase-Variablen ergeben 500 mit Logeintrag", async () => {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.equal((await checkout()).status, 500);
  assert.match(logs.join("\n"), /SUPABASE_SERVICE_ROLE_KEY must be set/);
});

test("subscription.updated: Status bestimmt Tier und Abo-ID", async () => {
  mockDatabase(rows(USER_ID));
  assert.equal((await subscription("updated", "active")).status, 200);
  assert.equal((await subscription("updated", "unpaid")).status, 200);
  assert.equal(requests[0].url.searchParams.get("stripe_customer_id"), "eq.cus_1");
  assert.deepEqual(
    requests.map(({ body }) => [body.tier, body.stripe_subscription_id]),
    [["pro", "sub_1"], ["free", null]],
  );
});

test("subscription.updated vor checkout: 200 mit Warnung", async () => {
  mockDatabase(rows());
  assert.equal((await subscription("updated", "active")).status, 200);
  assert.match(logs.join("\n"), /evt_1.*skipped/);
});

test("subscription.deleted vor checkout: 500, damit die Kündigung später greift", async () => {
  mockDatabase(rows());
  assert.equal((await subscription("deleted", "canceled")).status, 500);
  mockDatabase(rows(USER_ID));
  assert.equal((await subscription("deleted", "canceled")).status, 200);
  assert.equal(requests.at(-1)?.body.tier, "free");
});

test("ungültige Signatur ergibt 400 ohne Datenbankzugriff", async () => {
  mockDatabase(rows(USER_ID));
  const response = await POST(
    new Request("https://app.example.test/api/stripe/webhook", {
      method: "POST",
      body: "{}",
      headers: { "stripe-signature": "t=1,v1=00" },
    }),
  );
  assert.equal(response.status, 400);
  assert.equal(requests.length, 0);
});
