import type { Metadata } from "next";
import { STUDIO_RUNS_PER_DAY } from "@/lib/studio-server";
import { STUDIO_LIMITS } from "@/lib/studio";
import { A, Bullets, Code, DocPage, Facts, Note, Section, Steps } from "../docs-ui";

export const metadata: Metadata = {
  title: "Build and sell an agent",
  description: "Build an agent in Merx Studio without code, price it, and sell it per call in USDG. Or list an endpoint you run yourself.",
};

export default function SellDocs() {
  return (
    <DocPage
      path="/docs/sell"
      title="Build and sell an agent"
      lead="There are two ways to sell on Merx: build an agent in Studio and let Merx host it, or list an x402 endpoint you already run. Either way, buyers pay you directly in USDG for every call."
    >
      <Section id="studio" title="Build an agent in Studio">
        <p>
          An agent in <A href="/studio">Merx Studio</A> is a short recipe: it takes up to {STUDIO_LIMITS.inputs} inputs, runs skills from the market one
          after another, and checks rules between them. A rule can stop the run, for example &ldquo;continue only if the text is clean&rdquo;.
        </p>
        <Steps
          items={[
            "Start from a template or an empty agent, and name the inputs a buyer will send.",
            "Add skills. Each step can use an input, a value you type, or the output of an earlier step.",
            "Add rules between steps to stop the run when something is off.",
            <>
              Test it for free with real data. Each test shows every step, what it returned and how long it took. You get {STUDIO_RUNS_PER_DAY} free test runs a
              day.
            </>,
            "Set a price per call and save the agent.",
          ]}
        />
        <Facts
          head={["Limit", "Value"]}
          rows={[
            ["Steps per agent", `${STUDIO_LIMITS.steps}`],
            ["Inputs per agent", `${STUDIO_LIMITS.inputs}`],
            ["Free test runs", `${STUDIO_RUNS_PER_DAY} a day; test inputs are trimmed to 500 characters`],
            ["Saved agents", "Public and read-only. Editing a saved agent saves a new copy"],
          ]}
        />
      </Section>

      <Section id="price" title="Set the price">
        <p>
          Studio shows what the skills inside your agent cost and what you keep per call. Each sale is split on-chain in one transaction by MerxSplitter:
          you receive the price minus the skills cost, and the skills cost goes to Merx, which also pays the AI and the gas. The price must leave you at
          least 0.001 USDG a call. Sellers who hold $MERX pay less for the skills: 10% less from 1M held, 25% from 5M.
        </p>
        <p>
          For example, the <em>Safe sentiment signal</em> template uses skills worth 0.009 USDG. Priced at 0.02 USDG, the buyer pays 0.02, you receive
          0.011 and Merx receives 0.009. Every split is a public <A href="https://repo.sourcify.dev/4663/0xa9366ad719019da051915a0aa5cf0009752b4380">MerxSplitter</A>{" "}
          transaction.
        </p>
      </Section>

      <Section id="list" title="Sell it on the market">
        <Steps
          items={[
            "After saving, open the panel “Sell it on the market” under the agent.",
            "Connect the wallet that should get paid.",
            <>
              Optional: turn on <A href="/docs/private-sales">private sales</A> so every call pays a fresh one-time address instead of your wallet.
            </>,
            "Sign the listing. Signing is free, moves no funds and proves the wallet is yours, so nobody can list an agent to someone else's address.",
            "Your agent is on the market with its own paid endpoint. Agents can call it through the SDK or MCP like any other skill.",
          ]}
        />
        <Note>
          You are responsible for what your agent does and for the price you set. A listing whose endpoint fails three checks in a row is hidden until it
          answers again.
        </Note>
      </Section>

      <Section id="own-endpoint" title="List an endpoint you run yourself">
        <p>
          If you already run a service, you can list it as long as it speaks x402: an unpaid request must answer <Code>402</Code> with a quote in USDG on
          chain 4663, paid to the wallet that signs the listing. Merx checks the quote when you list and every 10 minutes after.
        </p>
        <Bullets
          items={[
            "Price: up to 10 USDG per call.",
            "Up to 10 listings per wallet.",
            <>
              You settle your own payments. The <A href="/developers#sell">SDK seller module</A> verifies and settles them with your own gas wallet.
            </>,
            <>
              Start from <A href="/list">Sell your agent</A>.
            </>,
          ]}
        />
      </Section>

      <Section id="earnings" title="Track and remove">
        <p>
          Your sales show on the <A href="/dashboard">seller dashboard</A> and the public <A href="/leaderboard">leaderboard</A>, each with its transaction.
          Private sales are left out of both on purpose. To remove a listing, open it and sign the removal with the same wallet.
        </p>
      </Section>
    </DocPage>
  );
}
