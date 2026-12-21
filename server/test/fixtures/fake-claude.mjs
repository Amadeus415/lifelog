#!/usr/bin/env node
// Stands in for the Claude Code command: same arguments, same output, canned answers.
const args = process.argv.slice(2);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

if (args[0] === 'auth') {
  say({ loggedIn: true, email: 'tester@example.com' });
} else {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { content } = JSON.parse(input).message;
  if (args.includes('--json-schema')) {
    const thing = (title, box, extra = {}) => ({
      title, box, brand: 'Acme', color: 'red', size: '', season: 'winter', tags: ['Rain Jacket', 'shell'],
      sections: ['hiking', 'not-a-section'], notes: 'Waterproof.', worn: false, turn: 0, ...extra,
    });
    const [, width, height] = content.at(-1).text.match(/(\d+) by (\d+)/).map(Number);
    // A wide photo is "two things side by side".
    const items =
      width > height
        ? [thing('Left thing', [0, 0, width / 2, height]), thing('Right thing', [width / 2, 0, width, height], { color: 'blue' })]
        : [thing('Rain shell', [0, 0, width, height])];
    say({ type: 'result', is_error: false, structured_output: { items } });
  } else {
    const lines = [
      '{"type":"text","text":"You are nearly ready."}',
      '{"type":"items","title":"Bring these","items":["i1","i99"]}',
      'not json at all',
      '{"type":"items","title":"Nothing real","items":["i98"]}',
      '{"type":"gap","name":"Warm hat","why":"Heads get cold.","priority":"essential"}',
    ].join('\n');
    // Split at awkward places, as a real stream would be.
    for (let i = 0; i < lines.length; i += 17) {
      say({ type: 'stream_event', event: { delta: { type: 'text_delta', text: lines.slice(i, i + 17) } } });
    }
    say({ type: 'result', is_error: false, result: lines });
  }
}
