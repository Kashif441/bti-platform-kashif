// The per-user agent token comes from agent-config.json (loaded into env by main.js).
// The server trusts the token's owner as the event's user, never a value in the payload.
function agentHeaders(extra = {}) {
  const token = process.env.BTI_AGENT_TOKEN;
  return token ? { ...extra, 'X-Agent-Token': token } : { ...extra };
}

module.exports = { agentHeaders };
