import assert from 'node:assert/strict';
import { parseYummyAnimeTvSearchHtml } from './providers/yummyAnime.ts';
import { parseAnidbCharactersXml, parseAnidbUrlOrId } from './anidbCharacters.ts';
import { isAllowedMediaProxyUrl } from '../audioAnalysis.ts';

// 1. YummyAnime.tv fast-search HTML parser
const sampleYummyHtml = `
  <a href="/2573-provozhajuschaja-v-poslednij-put-friren-r1.html" class="fast-search-result-item">
    <img src="/static/posters/40x60/friren.webp" />
    <div><b>Провожающая в последний путь Фрирен</b><div>2023, Сериалы</div></div>
  </a>
  <a href="/2573-provozhajuschaja-v-poslednij-put-friren-r1.html" class="fast-search-result-item">
    <div><b>Duplicate</b></div>
  </a>
  <a href="/186-kovboj-bibop-n1.html" class="fast-search-result-item">
    <div><b>Ковбой Бибоп</b><div>1998, Сериалы</div></div>
  </a>
`;
const parsedYummy = parseYummyAnimeTvSearchHtml(sampleYummyHtml);
assert.equal(parsedYummy.length, 2, 'deduplicates by anime id');
assert.equal(parsedYummy[0].id, '2573');
assert.equal(parsedYummy[0].year, 2023);
assert.equal(parsedYummy[1].title, 'Ковбой Бибоп');

// 2. AniDB URL / ID parser (must never pass arbitrary URLs)
assert.deepEqual(parseAnidbUrlOrId('https://anidb.net/anime/17617'), {
  anidbId: 17617,
  cleanQuery: '',
});
assert.deepEqual(parseAnidbUrlOrId('https://anidb.net/a17617?foo=1'), {
  anidbId: 17617,
  cleanQuery: '',
});
assert.deepEqual(parseAnidbUrlOrId('aid:17617'), { anidbId: 17617, cleanQuery: '' });
assert.deepEqual(parseAnidbUrlOrId('https://anidb.net/character/98765'), {
  characterId: 98765,
  cleanQuery: '',
});
assert.deepEqual(parseAnidbUrlOrId('Фрирен'), { cleanQuery: 'Фрирен' });

// 3. AniDB XML character parser (role sort, gender, entity decode, safe avatar check)
const sampleXml = `
  <anime id="17617">
    <titles><title xml:lang="x-jat" type="main">Sousou no Frieren</title></titles>
    <characters>
      <character id="200" type="secondary cast in">
        <name>Stark &amp; Co</name>
        <gender>male</gender>
        <picture>../escape.jpg</picture>
      </character>
      <character id="100" type="main character in">
        <name>Frieren</name>
        <gender>female</gender>
        <picture>292111.jpg</picture>
        <description>Elven mage [spoiler]test[/spoiler]</description>
      </character>
    </characters>
  </anime>
`;
const parsedChars = parseAnidbCharactersXml(sampleXml, 17617);
assert.equal(parsedChars.length, 2);
assert.equal(parsedChars[0].name, 'Frieren', 'sorts Main characters first');
assert.equal(parsedChars[0].role, 'Main');
assert.equal(parsedChars[0].gender, 'female');
assert.equal(parsedChars[0].avatar, 'https://cdn-eu.anidb.net/images/main/292111.jpg');
assert.equal(parsedChars[0].anidbUrl, 'https://anidb.net/character/100');
assert.equal(parsedChars[1].name, 'Stark & Co');
assert.equal(parsedChars[1].gender, 'male');
assert.equal(parsedChars[1].avatar, undefined, 'rejects unsafe path traversal filenames');
assert.deepEqual(parseAnidbCharactersXml('<error code="302">invalid</error>'), []);

// 4. Media proxy allowlist guards
assert.equal(isAllowedMediaProxyUrl('https://yummyanime.tv/stream.m3u8'), true);
assert.equal(isAllowedMediaProxyUrl('https://old.yummyani.me/stream.m3u8'), true);
assert.equal(isAllowedMediaProxyUrl('https://cloud2.solodcdn.com/hls/manifest.m3u8'), true);
assert.equal(isAllowedMediaProxyUrl('http://yummyanime.tv/stream.m3u8'), false);
assert.equal(isAllowedMediaProxyUrl('https://169.254.169.254/latest/meta-data'), false);
assert.equal(isAllowedMediaProxyUrl('https://evil.example.com/stream.m3u8'), false);

console.log('sources.check.ts: all assertions passed');
