/** Cleans a YouTube description down to the part that says what the video is about. */
import type { Video } from './types';

export const EXCERPT_LENGTH = 300;

/** Raise this when the cleaning changes, so saved excerpts are requested again. */
export const CLEANING_VERSION = 2;

const LINK = /(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*|\S+@\S+\.\S+/giu;
/** Stands for a removed link, so the text around it can still be judged. */
const LINK_MARK = '\u0001';
/** What comes right before a link when the text only introduces it. */
const POINTER = '[:：👉👇➡→⬇↓►▶]';
const POINTS_TO_LINK = new RegExp(`${POINTER}[\\s\\p{Emoji_Modifier}\\uFE0F]*${LINK_MARK}`, 'u');
const LINK_ON_NEXT_LINE = new RegExp(
  `(${POINTER}[\\p{Emoji_Modifier}\\uFE0F]*)[ \\t]*(?:\\n[ \\t]*)+(?=${LINK_MARK})`,
  'gu'
);
/** Chapter lines keep their title and lose the time. */
const CHAPTER_TIME = /^[\s([]*\d{1,2}:\d{2}(?::\d{2})?[\s)\]–—-]*/u;
const HASHTAG = /#[\p{L}\p{N}_]+/gu;
const DECORATION =
  /\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\uFE0F\u200D]|[-_=*~•|]{3,}/gu;
/** A sentence with a link and fewer words than this is only a label for the link. */
const MIN_WORDS_AROUND_LINK = 6;

/** "Direção: Fulano" says who made the video, not what it is about. */
const CREDITS =
  /^\P{L}*(?:cr[eé]ditos|credits|dire[cç][aã]o|directed by|produ[cç][aã]o|producer|produced by|roteiro|edi[cç][aã]o|edited by|imagens|trilha|m[uú]sicas?|music|fontes|sources)(?!\p{L})(?:[^:.!?]{0,40}:|\P{L}*$)/iu;

const PROMOTION = new RegExp(
  [
    'sponsor',
    'brought to you by',
    'use (?:the |my )?code',
    '(?:with|\\() ?code:? ',
    'discount',
    'coupon',
    '\\d+% off',
    'affiliate',
    'free (?:\\d+.(?:week|day) |\\w+ )?trial',
    '\\d+ (?:free weeks|weeks? (?:of .{1,20} )?free)',
    'get (?:a |the |your |my )?free ',
    '(?:with|w/) (?:your |a |any )?purchase',
    'black friday',
    'limited time',
    'sign up (?:for|to|here|now|with)',
    'enroll (?:in|now)',
    'apply to join',
    'subscribe(?: (?:to|for|here|now|and)|!)',
    'leave a like',
    "click .{0,3}join",
    'follow (?:me|us) ',
    'join (?:my|our|the) .{0,25}(?:discord|patreon|newsletter|channel|community|club|academy)',
    'join .{1,40} to help',
    'support (?:the|this|my|our) (?:channel|podcast|show|work)',
    'your support ',
    '(?:my|our|free|minha|nossa) (?:\\w+ ){0,2}newsletter',
    'no strings attached',
    'patreon',
    'my .{0,12}equipment',
    'business (?:inquir|enquir|contact)',
    'patrocin',
    'cupom',
    'desconto',
    'afiliad',
    'inscreva-se',
    'se inscrev',
    'me (?:sig[au]|segue)',
    'sig[au]-(?:me|nos)',
    'siga (?:o|a|nas|no|nos|também) ',
    '(?:deixe|deixa) (?:o |seu |o seu )like',
    '(?:gostou|curtiu) (?:d?o |meu |esse |este )?(?:conteúdo|vídeo)',
    'membro do canal',
    'torne-se membro',
    'clube de membros',
    'área de membros',
    'seja (?:um )?membro',
    'apoi(?:e|ar) (?:o|meu|esse) (?:canal|conteúdo|trabalho)',
    'contribuir com (?:o )?meu trabalho',
    'estude comigo',
    'honro a sua presença',
    'aprenda mais comigo',
    'meus (?:treinamentos|cursos)',
    'minha escola',
    'masterclass',
    'vagas limitadas',
    'replay por \\d+',
    'plano anual',
    'últimos dias de',
    'garanta (?:já|o|a|seu|sua) ',
    'não perca a chance',
    'essa oferta',
    'preços mais baixos',
    'link na (?:bio|descrição)',
    'contato comercial',
    'fale conosco',
    'redes sociais',
  ].join('|'),
  'iu'
);

const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

function keepsMeaning(sentence: string): boolean {
  if (PROMOTION.test(sentence) || POINTS_TO_LINK.test(sentence)) return false;
  const count = words(sentence.replace(HASHTAG, ''));
  return count > 0 && (!sentence.includes(LINK_MARK) || count >= MIN_WORDS_AROUND_LINK);
}

function cleanLine(raw: string): string {
  const line = raw.replace(CHAPTER_TIME, '');
  if (CREDITS.test(line)) return '';
  return line
    .split(/(?<=[.!?])\s+/u)
    .filter(keepsMeaning)
    .join(' ')
    .replaceAll(LINK_MARK, ' ')
    .replace(DECORATION, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function descriptionExcerpt(description: string): string {
  const text = description
    .replace(/\r\n/g, '\n')
    .replace(LINK, LINK_MARK)
    .replace(LINK_ON_NEXT_LINE, '$1 ')
    .split('\n')
    .map(cleanLine)
    .filter(Boolean)
    .join(' ');
  if (text.length <= EXCERPT_LENGTH) return text;
  const cut = text.slice(0, EXCERPT_LENGTH + 1);
  const space = cut.lastIndexOf(' ');
  return cut.slice(0, space > 0 ? space : EXCERPT_LENGTH);
}

/** What is kept from the YouTube Data API for one video. */
export interface VideoDetails {
  excerpt: string;
  durationSeconds: number;
  fetchedAt: number;
  /** Version of the cleaning that made the excerpt. */
  cleaning?: number;
}

/** Adds saved details to freshly read videos. A duration read from the page wins. */
export function withDetails(videos: Video[], details: Record<string, VideoDetails>): Video[] {
  return videos.map((video) => {
    const saved = details[video.id];
    if (!saved) return video;
    return {
      ...video,
      descriptionExcerpt: saved.excerpt || video.descriptionExcerpt,
      durationSeconds: video.durationSeconds || saved.durationSeconds,
    };
  });
}
