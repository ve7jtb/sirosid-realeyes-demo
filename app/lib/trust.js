// The trust plugin layer: where the authzen-client lives. The engine's
// PDP port asks one question — may this wallet trust this subject? — and
// the answer is POLICY, not plumbing: the page picks the plugin.
//
//   AuthzenTrustPlugin   the real one: the authzen-client against the
//                        environment's go-trust PDP (the AuthZEN
//                        evaluation, the answer mapped to the engine's
//                        {trusted, decision?, context?}). The client's
//                        own library plugs in here when it ships; today
//                        the plugin speaks plain fetch to the PDP's
//                        /evaluation and lets the page proxy it (a
//                        browser cannot cross-origin a PDP either).
//   AlwaysTrustedPlugin  the DEMO SHIM: every evaluation answers
//                        trusted — no authzen client, no PDP. Demos and
//                        test benches only; never a production page.
/** The DEMO shim: always trusted, no authzen client, no policy — the
 *  name says so. Demos and test benches ONLY; a production page brings
 *  the authzen-client (or the backend's PDP-proxy). An import of this
 *  class into production code is the review flag. */
export class DemoAlwaysTrustedPlugin {
    async evaluate(_ask) {
        return { trusted: true, decision: "Permit" };
    }
}
/** The old name — a deprecated alias for {@link DemoAlwaysTrustedPlugin},
 *  kept for the 0.1.x migrations. The name lied about itself. */
export class AlwaysTrustedPlugin extends DemoAlwaysTrustedPlugin {
}
/** The authzen-client's home: the AuthZEN evaluation against the
 *  environment's go-trust PDP (a backend's PDP-proxy included — the
 *  wallet-frontend's own /v1/evaluate path). `url` is the evaluation
 *  endpoint — a page-side proxy when the browser cannot reach it
 *  directly; `auth` supplies the evaluation's Authorization when the
 *  endpoint demands one. The authzen-client library itself plugs in
 *  behind this same interface when it ships. */
export class AuthzenTrustPlugin {
    #url;
    #auth;
    constructor(url, auth) {
        this.#url = url;
        this.#auth = auth;
    }
    async evaluate(ask) {
        const headers = { "Content-Type": "application/json" };
        if (this.#auth) {
            const token = await this.#auth();
            if (token)
                headers.Authorization = `Bearer ${token}`;
        }
        // Fail CLOSED on the transport: an error envelope or a captive
        // portal answering 200-with-junk must never be read as trust — and a
        // hung PDP must not hang every flow. (A non-JSON body already fell
        // through to Deny; the status and the timeout close the rest.)
        let response;
        try {
            response = await fetch(this.#url, {
                method: "POST",
                headers,
                body: JSON.stringify(ask),
                signal: AbortSignal.timeout(10_000),
            });
        }
        catch {
            return { trusted: false, decision: "Deny" };
        }
        if (!response.ok)
            return { trusted: false, decision: "Deny" };
        const answer = (await response.json().catch(() => ({})));
        // go-trust answers the boolean decision; the engine's port wants
        // {trusted, decision?, context?}.
        const decision = typeof answer.decision === "boolean"
            ? answer.decision ? "Permit" : "Deny"
            : typeof answer.decision === "string"
                ? answer.decision
                : "Deny";
        return {
            trusted: decision === "Permit",
            decision,
            context: answer.context,
        };
    }
}
/** Adapt any plugin to the engine's PDP port shape (the MiniWallet's
 *  `pdp` option accepts either — the plugin is the first-class form). */
export function asPdp(plugin) {
    return { evaluate: (request) => plugin.evaluate(request) };
}
