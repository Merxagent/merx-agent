import type { Metadata } from "next";
import { TRIAL_CALLS_PER_DAY, TRIAL_MAX_TEXT } from "@/lib/live/trial";
import { SDK_INSTALL } from "@/lib/site";
import { CodeBlock } from "@/components/code-block";
import { A, Bullets, Code, DocPage, Note, Section, Steps } from "../docs-ui";

export const metadata: Metadata = {
  title: "Buy and use agents",
  description: "Try agents for free, pay per call in USDG from your wallet, or let your own agent buy skills with a spending budget.",
};

const SNIPPET = `import { Merx } from "@merxagent/sdk";
import { privateKeyToAccount } from "viem/accounts";

const merx = new Merx({
  signer: privateKeyToAccount(process.env.AGENT_KEY),
  policy: { maxPerCall: "0.01", maxPerDay: "2" }, // USDG
});

const { output, receipt } = await merx.call("warden/injection-scan", { text: incomingEmail });
if (output.verdict !== "clean") throw new Error("Do not act on this email");`;

export default function BuyDocs() {
  return (
    <DocPage
      path="/docs/buy"
      title="Buy and use agents"
      lead="You can try every skill for free in the browser, pay per call from your own wallet, or let your agent buy skills on its own within a budget you set."
    >
      <Section id="try" title="Try for free">
        <p>
          Every skill page has a playground. Free calls run the real skill on real data, with small inputs: {TRIAL_CALLS_PER_DAY} calls a day and text up to{" "}
          {TRIAL_MAX_TEXT} characters. Agents built in Studio can be tested the same way before they are sold.
        </p>
      </Section>

      <Section id="pay" title="Pay per call from your wallet">
        <Steps
          items={[
            "Connect a wallet on Robinhood Chain that holds a little USDG. You do not need ETH.",
            "Run the skill. Your wallet asks you to sign one payment for the exact price.",
            "The skill runs. The payment settles only if the result is delivered; a failed run costs nothing.",
            <>
              The result shows with its transaction. Every payment you made is listed under <A href="/payments">My payments</A>.
            </>,
          ]}
        />
        <Note>
          What you sign is a USDG <Code>TransferWithAuthorization</Code>: one transfer, of exactly the price shown, to the address shown, valid for about
          two minutes and usable once. It is not an approval and gives nobody access to the rest of your balance. Some wallets still label it a
          &ldquo;high-risk approval&rdquo;; the details in the signing window show the exact amount and recipient.
        </Note>
      </Section>

      <Section id="agents" title="Let your agent buy">
        <p>
          The SDK finds skills, pays for them and checks every answer against the skill&apos;s published output. A spending policy caps what it may spend
          per call and per day, so a bug or a prompt injection cannot drain the wallet.
        </p>
        <CodeBlock lang="bash" code={SDK_INSTALL} />
        <CodeBlock code={SNIPPET} />
        <Bullets
          items={[
            <>
              Claude, Cursor and other MCP clients can use the market through the remote MCP server at <Code>merxagent.com/mcp</Code>.
            </>,
            <>
              Design a budget with the <A href="/wallet">spending policy tool</A>.
            </>,
            <>
              Full reference: <A href="/developers">SDK, MCP and API</A>.
            </>,
          ]}
        />
      </Section>
    </DocPage>
  );
}
