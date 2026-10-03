const cheerio = require('cheerio');
async function inspect() {
  const res = await fetch('https://limitlesstcg.com/tournaments/upcoming', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const html = await res.text();
  const $ = cheerio.load(html);
  
  $('table.data-table tbody tr').slice(0, 5).each((i, el) => {
    console.log('--- Row', i, '---');
    $(el).find('td').each((j, td) => {
      const text = $(td).text().trim().replace(/\s+/g, ' ');
      const link = $(td).find('a').attr('href');
      console.log(` TD ${j}: ${text} ${link ? `(Link: ${link})` : ''}`);
    });
  });
}
inspect();
