const cheerio = require('cheerio');
async function check() {
  const res = await fetch('https://locator.riftbound.uvsgames.com/events?lang=fr', {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  const text = await res.text();
  const $ = cheerio.load(text);
  
  let dataMatch = text.match(/window\.__NUXT__=(.*?);<\/script>/);
  if (dataMatch) {
      console.log('Found NUXT data');
  }
  
  let nextMatch = text.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/);
  if (nextMatch) {
      console.log('Found NEXT data. Length:', nextMatch[1].length);
      const data = JSON.parse(nextMatch[1]);
      console.log('Keys:', Object.keys(data));
      if (data.props && data.props.pageProps) {
        console.log('Page Props keys:', Object.keys(data.props.pageProps));
      }
  } else {
    // maybe it's RSC (React Server Components) payload in nextjs 13+ app router
    const rscLines = text.split('\n').filter(l => l.includes('{"name":"'));
    console.log('Found RSC JSON chunks:', rscLines.length);
  }
}
check();
