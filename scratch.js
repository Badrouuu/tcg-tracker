const https = require('https');

https.get('https://fr.onepiece-cardgame.com/events/', (resp) => {
  let data = '';
  resp.on('data', (chunk) => { data += chunk; });
  resp.on('end', () => {
    const matches = data.match(/href="([^"]+)"/g) || [];
    const events = matches.filter(h => h.includes('event') || h.includes('championship'));
    console.log(events.join('\n'));
  });
}).on("error", (err) => {
  console.log("Error: " + err.message);
});
