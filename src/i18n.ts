import type { Color, PieceSymbol } from 'chess.js';
import { storage } from './storage';

export type Lang = 'en' | 'pt';
export type DrawReason = 'stalemate' | 'material' | 'repetition' | 'fifty' | 'time';
type LevelName = 'easy' | 'medium' | 'hard';

/** What a move achieves, in the order it should be read out. */
export type MoveReason =
  | { kind: 'promotes'; piece: PieceSymbol }
  | { kind: 'takes'; piece: PieceSymbol }
  | { kind: 'check' | 'escapes' | 'centre' | 'develops' | 'improves' };

export type Stuck = 'kingInCheck' | 'inCheck' | 'pinned' | 'kingBoxed' | 'blocked';
/** Who a sentence is about. `side` is used when nobody at this device is "you". */
export type Actor = 'you' | 'computer' | 'friend' | 'side';

/** Fixed text that index.html refers to through `data-i18n`. */
const EN_STATIC = {
  pageTitle: 'Gambit: 3D chess',
  tagline: 'Tap a piece to see where it can go.',
  language: 'Language',
  playComputer: 'Play the computer',
  playComputerNote: 'Easy, medium or hard',
  invite: 'Invite a friend',
  inviteNote: 'Send a link, play on two phones',
  share: 'Share this device',
  shareNote: 'Two players take turns',
  level: 'Level',
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  youPlay: 'You play',
  white: 'Gold',
  black: 'Black',
  random: 'Random',
  whiteFirst: 'Gold moves first. Your friend gets the other side.',
  back: 'Back',
  start: 'Start game',
  createInvite: 'Create invite',
  inviteText: 'They open this link and the game starts.',
  copyLink: 'Copy link',
  shareLink: 'Share',
  cancelInvite: 'Cancel invite',
  promote: 'Promote your pawn',
  keepPlaying: 'Keep playing',
  seeBoard: 'See board',
  playAgain: 'Play again',
  toMenu: 'Back to menu',
  menu: 'Menu',
  sound: 'Sound',
  settings: 'Settings',
  vibration: 'Vibration',
  on: 'On',
  off: 'Off',
  style: 'Style',
  classic: 'Classic',
  magic: 'Witchcraft',
  timeEach: 'Minutes for each player, whole game',
  timeTurn: 'Time for each turn',
  noLimit: 'No limit',
  gameTime: 'Game time',
  tips: 'Danger tips',
  tipsNote: 'Warn when a move could lose the piece.',
  tipsOwner: 'Only whoever created the game can change this.',
  done: 'Done',
  board: 'Chess board',
  qr: 'QR code of the invite link',
};
export type StaticKey = keyof typeof EN_STATIC;

const PT_STATIC: Record<StaticKey, string> = {
  pageTitle: 'Gambit: xadrez 3D',
  tagline: 'Toque em uma peça para ver aonde ela pode ir.',
  language: 'Idioma',
  playComputer: 'Jogar contra o computador',
  playComputerNote: 'Fácil, médio ou difícil',
  invite: 'Convidar um amigo',
  inviteNote: 'Envie um link e joguem em dois celulares',
  share: 'Jogar neste aparelho',
  shareNote: 'Dois jogadores, um de cada vez',
  level: 'Nível',
  easy: 'Fácil',
  medium: 'Médio',
  hard: 'Difícil',
  youPlay: 'Você joga de',
  white: 'Douradas',
  black: 'Pretas',
  random: 'Sortear',
  whiteFirst: 'As douradas começam. Seu amigo fica com a outra cor.',
  back: 'Voltar',
  start: 'Começar',
  createInvite: 'Criar convite',
  inviteText: 'É só abrir este link para a partida começar.',
  copyLink: 'Copiar link',
  shareLink: 'Compartilhar',
  cancelInvite: 'Cancelar convite',
  promote: 'Promova seu peão',
  keepPlaying: 'Continuar jogando',
  seeBoard: 'Ver tabuleiro',
  playAgain: 'Jogar de novo',
  toMenu: 'Voltar ao menu',
  menu: 'Menu',
  sound: 'Som',
  settings: 'Ajustes',
  vibration: 'Vibração',
  on: 'Ligado',
  off: 'Desligado',
  style: 'Estilo',
  classic: 'Clássico',
  magic: 'Bruxaria',
  timeEach: 'Minutos por jogador, na partida toda',
  timeTurn: 'Tempo por turno',
  noLimit: 'Sem limite',
  gameTime: 'Tempo de partida',
  tips: 'Avisos de perigo',
  tipsNote: 'Avisa quando um lance pode perder a peça.',
  tipsOwner: 'Só quem criou a partida pode mudar isto.',
  done: 'Pronto',
  board: 'Tabuleiro de xadrez',
  qr: 'QR code do link do convite',
};

interface Recount {
  actor: Actor;
  color: Color;
  piece: PieceSymbol;
  to: string;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
  castled: boolean;
}

export interface Messages {
  fixed: Record<StaticKey, string>;
  /** Capitalised, for headings and buttons. */
  piece: Record<PieceSymbol, string>;
  color: Record<Color, string>;
  howItMoves: Record<PieceSymbol, string>;
  stuck: Record<Stuck, string>;
  levelNote: Record<LevelName, string>;
  draw: Record<DrawReason, string>;
  key: { move: string; capture: string; risky: string; guarded: string };
  /** What each piece looks like in the witchcraft style. */
  magicPiece: Record<PieceSymbol, string>;
  /** Under the choice of minutes. 0 means no limit. */
  limitNote: (minutes: number) => string;
  /** Under the choice of time for each turn. 0 means no limit. */
  turnNote: (seconds: number) => string;
  /** Says why the king may not enter a square. */
  guardedNote: (by: PieceSymbol, from: string) => { title: string; detail: string };
  gameLength: (time: string) => string;
  limitLifted: string;
  turnLimitLifted: string;

  tools: {
    undo: string;
    hint: string;
    top: string;
    threeD: string;
    turn: string;
    resign: string;
    rematch: string;
  };
  resume: string;
  you: string;
  computer: string;
  friend: string;
  level: Record<LevelName, string>;
  thinking: string;
  online: string;
  away: string;
  connecting: string;
  offline: string;
  waitingFriend: string;
  cannotConnect: string;
  inviteClosed: string;
  inviteClosedNote: string;
  watching: (title: string) => string;
  watchingTitle: string;
  watchingNote: string;
  visitorTitle: string;
  visitorText: string;
  visitorAccept: string;
  visitorDecline: string;
  seated: string;
  aiFailed: string;
  aiFailedNote: string;
  savedAi: (level: LevelName) => string;
  savedOnline: string;
  savedLocal: string;
  savedMove: (title: string, move: number) => string;
  copied: string;
  shareText: string;
  badLink: string;
  onlineFailed: string;
  friendJoined: string;
  rematchSent: string;
  rematchWanted: string;
  rematchAccept: string;
  newGame: (color: Color | null) => string;
  hintBusy: string;
  hintBusyNote: string;
  hintTitle: string;
  resignTitle: string;
  resignText: string;
  resignAction: string;
  drawTitle: string;
  youWin: string;
  youLose: string;
  sideWins: (color: Color) => string;
  byMate: string;
  byResignation: string;
  byTime: string;
  timeText: (loser: Color) => string;
  mateText: (loser: Color) => string;
  resignedText: (loser: Color) => string;
  joining: string;
  joiningNote: string;
  yourTurn: string;
  toMove: (actor: Actor, color: Color) => string;
  withCheck: (title: string) => string;
  checkNote: string;
  tapToSee: string;
  whiteStarts: string;
  notYours: (piece: PieceSymbol, owner: Color, mover: Color) => { title: string; detail: string };
  recount: (move: Recount) => string;
  castleHint: string;
  noWebgl: string;
  mateHint: (piece: PieceSymbol, to: string) => string;
  moveHint: (piece: PieceSymbol, to: string, reasons: readonly MoveReason[]) => string;
}

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);

// ----- English -----

const EN_PIECE: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
const EN_COLOR: Record<Color, string> = { w: 'Gold', b: 'Black' };
const enActor = (actor: Actor, color: Color): string =>
  ({ you: 'You', computer: 'Computer', friend: 'Friend', side: EN_COLOR[color] })[actor];
const enSpan = (seconds: number): string =>
  seconds < 60 ? `${seconds} seconds` : seconds === 60 ? '1 minute' : `${seconds / 60} minutes`;
const enReason = (reason: MoveReason): string => {
  switch (reason.kind) {
    case 'promotes':
      return `becomes a ${EN_PIECE[reason.piece]}`;
    case 'takes':
      return `takes the ${EN_PIECE[reason.piece]}`;
    case 'check':
      return 'gives check';
    case 'escapes':
      return 'gets out of danger';
    case 'centre':
      return 'takes hold of the centre';
    case 'develops':
      return 'brings a new piece into play';
    case 'improves':
      return 'improves your position';
  }
};

const en: Messages = {
  fixed: EN_STATIC,
  piece: { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' },
  color: EN_COLOR,
  howItMoves: {
    p: 'Moves forward, captures diagonally.',
    n: 'Jumps in an L shape, over anything.',
    b: 'Slides diagonally, any distance.',
    r: 'Slides straight, any distance.',
    q: 'Slides in any direction, any distance.',
    k: 'Moves one square in any direction, but never onto an attacked square.',
  },
  stuck: {
    kingInCheck: 'No safe square. Block the check or take the attacker.',
    inCheck: 'Your king is in check, and this piece cannot help.',
    pinned: 'Pinned. Moving it would leave your king open to attack.',
    kingBoxed: 'No safe square to step to right now.',
    blocked: 'Blocked for now.',
  },
  levelNote: {
    easy: 'Makes mistakes. Good for learning.',
    medium: 'Plays sensibly and punishes free pieces.',
    hard: 'Thinks many moves ahead. Good luck.',
  },
  draw: {
    stalemate: 'No legal move left, and no check.',
    material: 'Not enough pieces left to checkmate.',
    repetition: 'Same position three times.',
    fifty: 'Fifty moves without a capture or pawn move.',
    time: 'Time ran out, but the other side has only a king left.',
  },
  key: { move: 'Can move here', capture: 'Can capture', risky: 'You could lose it', guarded: 'Attacked, not allowed' },
  magicPiece: { p: 'cauldron', n: 'dragon', b: 'wizard', r: 'enchanted tower', q: 'witch', k: 'sorcerer king' },
  limitNote: (minutes) =>
    minutes ? `Whoever uses up ${minutes} minutes loses.` : 'No limit. Time is still counted.',
  turnNote: (seconds) =>
    seconds ? `Whoever takes longer than ${enSpan(seconds)} to move loses.` : 'Think about each move as long as you like.',
  guardedNote: (by, from) => ({
    title: 'The king cannot go there',
    detail: `The ${EN_PIECE[by]} on ${from} attacks that square.`,
  }),
  gameLength: (time) => `Game time: ${time}.`,
  limitLifted: 'No time limit: your friend has an older version of Gambit.',
  turnLimitLifted: 'No limit for each turn: your friend has an older version of Gambit.',
  tools: { undo: 'Undo', hint: 'Hint', top: 'Top view', threeD: '3D view', turn: 'Turn', resign: 'Resign', rematch: 'Rematch' },
  resume: 'Continue your game',
  you: 'You',
  computer: 'Computer',
  friend: 'Friend',
  level: { easy: 'easy', medium: 'medium', hard: 'hard' },
  thinking: 'thinking',
  online: 'online',
  away: 'away',
  connecting: 'connecting',
  offline: 'no connection',
  waitingFriend: 'Waiting for your friend',
  cannotConnect: 'Cannot connect. Try another network, such as mobile data.',
  inviteClosed: 'Invite cancelled',
  inviteClosedNote: 'Your friend withdrew this invite. Ask for a new link.',
  watching: (title) => `Watching: ${title}`,
  watchingTitle: 'You are watching',
  watchingNote: 'Two players already have the seats in this game.',
  visitorTitle: 'Give away the seat?',
  visitorText: 'Your friend is away, and someone else opened the link. If it is your friend in another browser, let them in.',
  visitorAccept: 'Let them in',
  visitorDecline: 'Keep waiting',
  seated: 'You have a seat now. Good luck!',
  aiFailed: 'The computer did not load',
  aiFailedNote: 'Your game is saved. Reload the page to go on.',
  savedAi: (level) => `Computer, ${level}`,
  savedOnline: 'Online with a friend',
  savedLocal: 'On this device',
  savedMove: (title, move) => `${title}, move ${move}`,
  copied: 'Copied',
  shareText: 'Play chess with me',
  badLink: 'This invite link is incomplete. Ask for it again.',
  onlineFailed: 'Could not start the online game. Check your connection.',
  friendJoined: 'Your friend joined. Good luck!',
  rematchSent: 'Rematch sent. Waiting for your friend.',
  rematchWanted: 'Your friend wants a rematch.',
  rematchAccept: 'Accept rematch',
  newGame: (color) => (color ? `New game. You play ${EN_COLOR[color]}.` : 'New game.'),
  hintBusy: 'Looking for a good move',
  hintBusyNote: 'This takes a second or two.',
  hintTitle: 'Try this',
  resignTitle: 'Resign this game?',
  resignText: 'Your opponent wins.',
  resignAction: 'Resign',
  drawTitle: 'Draw',
  youWin: 'You win',
  youLose: 'You lose',
  sideWins: (color) => `${EN_COLOR[color]} wins`,
  byMate: 'By checkmate.',
  byResignation: 'By resignation.',
  byTime: 'On time.',
  timeText: (loser) => `${EN_COLOR[loser]} ran out of time.`,
  mateText: (loser) => `Checkmate. ${EN_COLOR[loser]}'s king is attacked and has nowhere to go.`,
  resignedText: (loser) => `${EN_COLOR[loser]} resigned.`,
  joining: 'Joining the game',
  joiningNote: 'Waiting to hear from your friend.',
  yourTurn: 'Your turn',
  toMove: (actor, color) => `${enActor(actor, color)} to move`,
  withCheck: (title) => `${title}: check!`,
  checkNote: 'The king is attacked. It must be made safe now.',
  tapToSee: 'Tap a piece to see where it can go.',
  whiteStarts: 'Gold moves first.',
  notYours: (piece, owner, mover) => ({
    title: `${EN_COLOR[owner]}'s ${EN_PIECE[piece]}`,
    detail: `Tap a ${EN_COLOR[mover]} piece to move.`,
  }),
  recount: ({ actor, color, piece, to, captured, promotion, castled }) => {
    const who = enActor(actor, color);
    if (castled) return `${who} castled.`;
    const crowned = promotion ? `, which became a ${EN_PIECE[promotion]}` : '';
    return captured
      ? `${who} took a ${EN_PIECE[captured]} on ${to} with the ${EN_PIECE[piece]}${crowned}.`
      : `${who} moved the ${EN_PIECE[piece]} to ${to}${crowned}.`;
  },
  noWebgl: 'This browser cannot draw 3D graphics. Try an updated Chrome, Safari or Firefox.',
  castleHint: 'Castle: it tucks your king away and brings the rook into play.',
  mateHint: (piece, to) => `${capital(EN_PIECE[piece])} to ${to} is checkmate.`,
  moveHint: (piece, to, reasons) => `${capital(EN_PIECE[piece])} to ${to} ${reasons.map(enReason).join(' and ')}.`,
};

// ----- Brazilian Portuguese -----

const PT_PIECE: Record<PieceSymbol, string> = {
  p: 'peão',
  n: 'cavalo',
  b: 'bispo',
  r: 'torre',
  q: 'dama',
  k: 'rei',
};
const isFeminine = (piece: PieceSymbol): boolean => piece === 'r' || piece === 'q';
const ptThe = (piece: PieceSymbol): string => `${isFeminine(piece) ? 'a' : 'o'} ${PT_PIECE[piece]}`;
const ptA = (piece: PieceSymbol): string => `${isFeminine(piece) ? 'uma' : 'um'} ${PT_PIECE[piece]}`;
const PT_COLOR: Record<Color, string> = { w: 'Douradas', b: 'Pretas' };
const ptColor = (color: Color): string => PT_COLOR[color].toLowerCase();
const ptSpan = (seconds: number): string =>
  seconds < 60 ? `${seconds} segundos` : seconds === 60 ? '1 minuto' : `${seconds / 60} minutos`;
const ptReason = (reason: MoveReason): string => {
  switch (reason.kind) {
    case 'promotes':
      return `vira ${ptA(reason.piece)}`;
    case 'takes':
      return `captura ${ptThe(reason.piece)}`;
    case 'check':
      return 'dá xeque';
    case 'escapes':
      return 'sai do perigo';
    case 'centre':
      return 'ocupa o centro';
    case 'develops':
      return 'põe mais uma peça em jogo';
    case 'improves':
      return 'melhora sua posição';
  }
};

const pt: Messages = {
  fixed: PT_STATIC,
  piece: { p: 'Peão', n: 'Cavalo', b: 'Bispo', r: 'Torre', q: 'Dama', k: 'Rei' },
  color: PT_COLOR,
  howItMoves: {
    p: 'Anda para a frente e captura na diagonal.',
    n: 'Pula em L, por cima de qualquer peça.',
    b: 'Anda na diagonal, quantas casas quiser.',
    r: 'Anda em linha reta, quantas casas quiser.',
    q: 'Anda em qualquer direção, quantas casas quiser.',
    k: 'Anda uma casa em qualquer direção, menos para uma casa atacada.',
  },
  stuck: {
    kingInCheck: 'Nenhuma casa segura. Bloqueie o xeque ou capture quem ataca.',
    inCheck: 'Seu rei está em xeque, e esta peça não pode ajudar.',
    pinned: 'Peça cravada. Se ela sair, seu rei fica exposto.',
    kingBoxed: 'Nenhuma casa segura para ir agora.',
    blocked: 'Sem saída por enquanto.',
  },
  levelNote: {
    easy: 'Comete erros. Bom para aprender.',
    medium: 'Joga com cuidado e captura peças soltas.',
    hard: 'Pensa muitos lances à frente. Boa sorte.',
  },
  draw: {
    stalemate: 'Rei afogado: não há lance possível, nem xeque.',
    material: 'Não sobraram peças suficientes para dar mate.',
    repetition: 'A mesma posição apareceu três vezes.',
    fifty: 'Cinquenta lances sem captura nem lance de peão.',
    time: 'O tempo acabou, mas o outro lado só tem o rei.',
  },
  key: { move: 'Pode ir', capture: 'Pode capturar', risky: 'Pode perder a peça', guarded: 'Atacada, não pode' },
  magicPiece: { p: 'caldeirão', n: 'dragão', b: 'mago', r: 'torre encantada', q: 'bruxa', k: 'rei feiticeiro' },
  limitNote: (minutes) =>
    minutes ? `Quem gastar ${minutes} minutos perde.` : 'Sem limite. O tempo é contado mesmo assim.',
  turnNote: (seconds) =>
    seconds ? `Quem demorar mais de ${ptSpan(seconds)} em um lance perde.` : 'Pense em cada lance o quanto quiser.',
  guardedNote: (by, from) => ({
    title: 'O rei não pode ir para lá',
    detail: `${capital(ptThe(by))} em ${from} ataca essa casa.`,
  }),
  gameLength: (time) => `Tempo de partida: ${time}.`,
  limitLifted: 'Sem limite de tempo: seu amigo está com uma versão antiga do Gambit.',
  turnLimitLifted: 'Sem limite por turno: seu amigo está com uma versão antiga do Gambit.',
  tools: { undo: 'Desfazer', hint: 'Dica', top: 'De cima', threeD: 'Em 3D', turn: 'Girar', resign: 'Desistir', rematch: 'Revanche' },
  resume: 'Continuar a partida',
  you: 'Você',
  computer: 'Computador',
  friend: 'Amigo',
  level: { easy: 'fácil', medium: 'médio', hard: 'difícil' },
  thinking: 'pensando',
  online: 'online',
  away: 'ausente',
  connecting: 'conectando',
  offline: 'sem conexão',
  waitingFriend: 'Esperando seu amigo',
  cannotConnect: 'Sem conexão. Tente outra rede, como os dados móveis.',
  inviteClosed: 'Convite cancelado',
  inviteClosedNote: 'Seu amigo cancelou este convite. Peça um novo link.',
  watching: (title) => `Assistindo: ${title[0].toLowerCase()}${title.slice(1)}`,
  watchingTitle: 'Você está assistindo',
  watchingNote: 'Esta partida já tem dois jogadores.',
  visitorTitle: 'Ceder o lugar?',
  visitorText:
    'Seu amigo está ausente, e outra pessoa abriu o link. Se for o seu amigo em outro navegador, deixe entrar.',
  visitorAccept: 'Deixar entrar',
  visitorDecline: 'Continuar esperando',
  seated: 'Agora você está na partida. Boa sorte!',
  aiFailed: 'O computador não carregou',
  aiFailedNote: 'Sua partida está salva. Recarregue a página para continuar.',
  savedAi: (level) => `Computador, ${pt.level[level]}`,
  savedOnline: 'Online com um amigo',
  savedLocal: 'Neste aparelho',
  savedMove: (title, move) => `${title}, lance ${move}`,
  copied: 'Copiado',
  shareText: 'Vamos jogar xadrez?',
  badLink: 'Este link de convite está incompleto. Peça outro.',
  onlineFailed: 'Não foi possível iniciar a partida online. Verifique sua conexão.',
  friendJoined: 'Seu amigo entrou. Boa sorte!',
  rematchSent: 'Revanche pedida. Esperando seu amigo.',
  rematchWanted: 'Seu amigo quer revanche.',
  rematchAccept: 'Aceitar revanche',
  newGame: (color) => (color ? `Nova partida. Você joga de ${ptColor(color)}.` : 'Nova partida.'),
  hintBusy: 'Procurando um bom lance',
  hintBusyNote: 'Leva um ou dois segundos.',
  hintTitle: 'Tente isto',
  resignTitle: 'Desistir da partida?',
  resignText: 'A vitória fica com o adversário.',
  resignAction: 'Desistir',
  drawTitle: 'Empate',
  youWin: 'Você venceu',
  youLose: 'Você perdeu',
  sideWins: (color) => `${PT_COLOR[color]} vencem`,
  byMate: 'Por xeque-mate.',
  byResignation: 'Por desistência.',
  byTime: 'No tempo.',
  timeText: (loser) => `O tempo das ${ptColor(loser)} acabou.`,
  mateText: (loser) => `Xeque-mate. O rei das ${ptColor(loser)} está atacado e não tem para onde ir.`,
  resignedText: (loser) => `As ${ptColor(loser)} desistiram.`,
  joining: 'Entrando na partida',
  joiningNote: 'Esperando resposta do seu amigo.',
  yourTurn: 'Sua vez',
  toMove: (actor, color) =>
    ({
      you: 'Sua vez',
      computer: 'Vez do computador',
      friend: 'Vez do seu amigo',
      side: `Vez das ${ptColor(color)}`,
    })[actor],
  withCheck: (title) => `${title}: xeque!`,
  checkNote: 'O rei está atacado. É preciso protegê-lo agora.',
  tapToSee: 'Toque em uma peça para ver aonde ela pode ir.',
  whiteStarts: 'As douradas começam.',
  notYours: (piece, owner, mover) => ({
    title: `${capital(PT_PIECE[piece])} das ${ptColor(owner)}`,
    detail: `Toque em uma peça das ${ptColor(mover)} para jogar.`,
  }),
  recount: ({ actor, color, piece, to, captured, promotion, castled }) => {
    const plural = actor === 'side';
    const who = { you: 'Você', computer: 'O computador', friend: 'Seu amigo', side: `As ${ptColor(color)}` }[actor];
    if (castled) return `${who} ${plural ? 'fizeram' : 'fez'} o roque.`;
    const crowned = promotion ? `, que virou ${ptA(promotion)}` : '';
    return captured
      ? `${who} ${plural ? 'capturaram' : 'capturou'} ${ptA(captured)} em ${to} com ${ptThe(piece)}${crowned}.`
      : `${who} ${plural ? 'moveram' : 'moveu'} ${ptThe(piece)} para ${to}${crowned}.`;
  },
  noWebgl: 'Este navegador não consegue mostrar gráficos 3D. Tente um Chrome, Safari ou Firefox atualizado.',
  castleHint: 'Faça o roque: ele protege seu rei e põe a torre em jogo.',
  mateHint: (piece, to) => `${capital(PT_PIECE[piece])} em ${to} é xeque-mate.`,
  moveHint: (piece, to, reasons) => `${capital(PT_PIECE[piece])} em ${to} ${reasons.map(ptReason).join(' e ')}.`,
};

// ----- Choice -----

const CATALOG: Record<Lang, Messages> = { en, pt };
const STORAGE_KEY = 'gambit.lang';
let current: Lang = 'en';

export const lang = (): Lang => current;
/** Every text in the chosen language. */
export const t = (): Messages => CATALOG[current];

/** Uses the player's earlier choice, or else the browser's language. */
export function detectLang(): Lang {
  const saved = storage.get(STORAGE_KEY);
  if (saved === 'en' || saved === 'pt') return saved;
  return navigator.language.toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

/** Switches language without touching the page. */
export function setLang(next: Lang): void {
  current = next;
}

/** Switches language, remembers it, and rewrites the fixed text in the page. */
export function applyLang(next: Lang): void {
  setLang(next);
  storage.set(STORAGE_KEY, next);
  const { fixed } = t();
  document.documentElement.lang = next === 'pt' ? 'pt-BR' : 'en';
  document.title = fixed.pageTitle;
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = fixed[element.dataset.i18n as StaticKey];
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    element.setAttribute('aria-label', fixed[element.dataset.i18nLabel as StaticKey]);
  }
}
