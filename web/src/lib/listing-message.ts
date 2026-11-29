// Shared by the browser (to sign) and the server (to verify). Keep this file free of server-only imports.

export function listingMessage(s: { agentName: string; name: string; endpoint: string; payTo: string; issued: string }) {
  return `List on Merx Agent\nAgent: ${s.agentName}\nSkill: ${s.name}\nEndpoint: ${s.endpoint}\nPay-to: ${s.payTo.toLowerCase()}\nIssued: ${s.issued}`;
}

export function removalMessage(id: string, issued: string) {
  return `Remove from Merx Agent\nListing: ${id}\nIssued: ${issued}`;
}
