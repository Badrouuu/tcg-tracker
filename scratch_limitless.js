const cheerio = require('cheerio');
const chrono = require('chrono-node');

async function run() {
  const res = await fetch('https://limitlesstcg.com/tournaments/upcoming', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const html = await res.text();
  const $ = cheerio.load(html);
  
  const scrapedEvents = [];
  $('table.data-table tbody tr').each((i, el) => {
    const tds = $(el).find('td');
    if (tds.length < 5) return;

    const rawDate = $(tds[0]).text().trim();
    const rawName = $(tds[2]).text().trim();
    let registrationLink = $(tds[4]).find('a').attr('href') || $(tds[2]).find('a').attr('href') || '';
    
    if (registrationLink && registrationLink.startsWith('/')) {
        registrationLink = `https://limitlesstcg.com${registrationLink}`;
    }

    const results = chrono.en.parse(rawDate);
    if (results.length === 0) return;
    const parsedDate = results[0].start.date();

    const nameParts = rawName.split(' ');
    const possibleCity = nameParts.slice(1).join(' ').trim(); 

    if (rawName.toLowerCase().includes('regional') || rawName.toLowerCase().includes('international') || rawName.toLowerCase().includes('special')) {
        scrapedEvents.push({
          game: 'Pokémon',
          name: `Pokémon ${rawName}`,
          date: parsedDate.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
          location: possibleCity || 'Unknown',
          organizer: 'Play! Pokémon',
          registrationLink: registrationLink,
          timestamp: parsedDate.getTime()
        });
      }
  });

  console.log(scrapedEvents);
}
run();
