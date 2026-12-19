/** True when the reply failed to answer a host-specific stay fact. */
export function assistantReplyNeedsEscalation(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return true;

  const missingHostFact = [
    /not (in|found in) (the )?(house )?guide/,
    /isn'?t (in|listed in) (the )?(house )?guide/,
    /don'?t have (that|this|the) (wifi|wi-?fi|code|password|check-?in|check-?out)/,
    /do not have (that|this|the) (wifi|wi-?fi|code|password|check-?in|check-?out)/,
    /wasn'?t provided/,
    /haven'?t been given/,
    /host (didn'?t|did not|hasn'?t|has not) (list|provide|include)/,
    /couldn'?t generate/,
    /try rephrasing/,
  ];

  return missingHostFact.some((pattern) => pattern.test(t));
}
