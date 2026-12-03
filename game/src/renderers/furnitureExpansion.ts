/** 原版家具的 P2 插画，使用 80×80 草图坐标对齐不同尺寸的房间物件。 */
import type { FurnitureArtOptions } from './furniture';

const box = (x: number, y: number, w: number, h: number, fill: string, edge = '#C084FC', r = 4) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${edge}" stroke-width="2"/>`;
const dot = (x: number, y: number, r: number, fill: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const line = (d: string, color: string, width = 3) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const cloud = '<path d="M8 49Q0 35 15 31Q15 14 32 17Q42 4 54 19Q72 13 73 32Q85 43 71 49Z" fill="#fff" stroke="#7DD3FC" stroke-width="2"/>';
const rainbow = ['#FB7185','#FBBF24','#34D399','#60A5FA','#A78BFA'].map((c,i) => {
  const r = 23 - i * 4;
  return line(`M${40-r} 40a${r} ${r} 0 0 1 ${r*2} 0`, c, 4);
}).join('');
const berry = '<path d="M-7 -3Q0 -8 7 -3Q8 4 0 9Q-8 4 -7 -3Z" fill="#FB7185"/><path d="M-5 -4L0 -8L5 -4L0 -2Z" fill="#10B981"/><path d="M-3 1v1m6 -1v1m-3 2v1" stroke="#fff" stroke-linecap="round"/>';
const blossom = (x: number, y: number, fill: string) =>
  [[-5,0],[0,-5],[5,0],[0,5]].map(([dx,dy]) => dot(x+dx,y+dy,4,fill)).join('') + dot(x,y,3,'#FDE047');
const pawn = (x: number, y: number, color: string) =>
  dot(x-6,y-4,3,color)+dot(x,y-8,3,color)+dot(x+6,y-4,3,color)+`<ellipse cx="${x}" cy="${y+3}" rx="6" ry="4" fill="${color}"/>`;
const cup = (x: number, y: number, c: string) =>
  `<g transform="translate(${x} ${y})"><path d="M-7 0H5V10Q0 14 -6 10Z" fill="${c}" stroke="#F472B6"/><path d="M5 2Q14 1 6 8" fill="none" stroke="#F472B6" stroke-width="1.5"/></g>`;
const star = (x: number, y: number, c: string) =>
  `<path d="M0 -8L2 -3L8 -3L4 1L5 7L0 4L-5 7L-4 1L-8 -3L-2 -3Z" fill="${c}" transform="translate(${x} ${y})"/>`;
const frame = (x: number, y: number, fill: string) =>
  box(x,y,20,24,'#FFF7ED','#F59E0B',2)+box(x+3,y+3,14,18,fill,'#FFF',2)+star(x+10,y+11,'#FFF');
const bow = '<path d="M40 20Q23 18 27 10Q33 4 40 16Q47 4 53 10Q57 18 40 20Z" fill="#F472B6" stroke="#BE185D" stroke-width="1.5"/>';
const cookie = (x: number, y: number) =>
  dot(x,y,9,'#FBBF24') + dot(x-3,y-3,1.7,'#92400E') + dot(x+4,y,1.7,'#92400E') + dot(x-1,y+4,1.7,'#92400E');

export const P2_FURNITURE_ART: Record<string, (o: FurnitureArtOptions) => string> = {
  rainbow_desk: () => box(9,47,8,30,'#A78BFA')+box(62,47,8,30,'#A78BFA')+rainbow+
    box(4,40,72,10,'#F9A8D4','#DB2777')+box(46,50,21,14,'#FCE7F3','#EC4899')+dot(56,57,2,'#BE185D'),
  cloud_chair: ({state}) => box(15,53,8,24,'#60A5FA')+box(57,53,8,24,'#60A5FA')+cloud+
    box(6,47,68,12,state?.sitting?'#A78BFA':'#BAE6FD','#60A5FA')+dot(32,36,2,'#4338CA')+dot(48,36,2,'#4338CA')+line('M36 39Q40 44 44 39','#4338CA',1.5),
  shell_lamp: ({state}) => (state?.on ? '<ellipse cx="40" cy="33" rx="37" ry="35" fill="#FEF08A" opacity=".69"/>' : '')+
    box(36,40,8,33,'#A78BFA')+'<ellipse cx="40" cy="73" rx="23" ry="5" fill="#C4B5FD" stroke="#7C3AED" stroke-width="2"/>'+
    `<path d="M29 48C-3 30 15 8 24 16Q31 1 40 13Q49 1 56 16C65 8 83 30 51 48Z" fill="${state?.on?'#FDE68A':'#F9A8D4'}" stroke="#DB2777" stroke-width="2"/>`+
    line('M23 20L34 44M40 16V45M57 20L46 44','#FFF',2)+dot(40,45,5,'#FFF'),
  candy_rug: () => '<ellipse cx="40" cy="41" rx="38" ry="34" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/><ellipse cx="40" cy="41" rx="33" ry="27" fill="#FFF1F2" stroke="#FFF" stroke-width="3"/><path d="M29 36L15 25V57L30 46M51 36L65 25V57L50 46" fill="#A78BFA"/><ellipse cx="40" cy="41" rx="15" ry="13" fill="#FBBF24"/><path d="M34 31Q29 41 35 51M46 31Q51 41 45 51" fill="none" stroke="#FFF" stroke-width="2"/>',
  bunny_rack: () => box(35,20,10,54,'#FBBF24','#B45309')+box(12,71,56,7,'#FB923C','#B45309')+
    line('M40 40L13 32M40 47L67 39','#D97706',6)+'<ellipse cx="32" cy="12" rx="5" ry="11" fill="#F9A8D4"/><ellipse cx="48" cy="12" rx="5" ry="11" fill="#F9A8D4"/>'+
    dot(40,23,13,'#FFF7ED')+dot(35,22,1.6,'#78350F')+dot(45,22,1.6,'#78350F')+dot(40,26,2,'#F472B6'),
  star_curtain: () => line('M4 7H76','#A78BFA',5)+dot(5,7,4,'#FDE047')+dot(75,7,4,'#FDE047')+
    '<path d="M10 9H38Q36 35 29 44L36 74Q19 79 10 73Z M70 9H42Q44 35 51 44L44 74Q61 79 70 73Z" fill="#6366F1" stroke="#4338CA" stroke-width="2"/>'+
    star(23,26,'#FDE047')+star(57,31,'#FDE047')+star(22,60,'#FFF')+line('M11 45H29M51 45H69','#F9A8D4',4),
  vanity_stool: ({state}) => line('M20 37L14 73M60 37L66 73M20 61H60','#D97706',6)+
    `<ellipse cx="40" cy="${state?.sitting?31:26}" rx="32" ry="17" fill="#F9A8D4" stroke="#DB2777" stroke-width="3"/>`+dot(40,25,4,'#FFF'),
  pink_fridge: ({state}) => box(9,4,62,71,'#F9A8D4','#DB2777',10)+box(15,73,10,5,'#A78BFA')+box(55,73,10,5,'#A78BFA')+
    (state?.open ? box(17,13,44,53,'#FFF','#F472B6')+line('M18 35H60M18 53H60','#BAE6FD')+cup(35,19,'#FBCFE8')+`<g transform="translate(45 46)">${berry}</g><path d="M58 14L76 8V70L58 65Z" fill="#F472B6" stroke="#DB2777" stroke-width="2"/>` :
      line('M10 31H70M52 18H62M52 39H62','#DB2777')+star(28,43,'#FDE047')),
  toy_phone: () => box(11,26,58,48,'#C4B5FD','#7C3AED',11)+
    '<path d="M6 29Q4 12 20 10Q40 4 60 10Q76 12 74 29L60 34L53 23H27L20 34Z" fill="#FB7185" stroke="#BE185D" stroke-width="2"/>'+dot(40,48,14,'#FFF')+
    [0,1,2,3,4,5].map(i=>dot(40+10*Math.cos(i),48+10*Math.sin(i),2,'#A78BFA')).join(''),
  toy_kitchen: () => box(6,31,68,45,'#2DD4BF','#0F766E')+box(10,53,31,18,'#D1FAE5','#0F766E')+box(47,48,22,23,'#F9A8D4','#DB2777')+
    box(6,23,68,16,'#FFF7ED','#FDA4AF')+dot(22,31,6,'#F472B6')+dot(40,31,6,'#A78BFA')+
    line('M62 25V14Q62 7 54 10L51 15','#38BDF8',3)+line('M15 47H35M52 54H64','#FFF',2),
  photo_wall: () => box(4,9,72,59,'#FCE7F3','#F472B6',9)+frame(9,22,'#FDBA74')+frame(30,33,'#C4B5FD')+frame(51,16,'#7DD3FC'),
  butterfly_mobile: () => line('M12 14H68M22 15V35M57 15V48','#A78BFA',3)+
    '<path d="M22 41C-6 19 0 54 17 44C2 60 18 65 22 48C26 65 42 60 27 44C44 54 50 19 22 41Z" fill="#FB7185" stroke="#BE185D"/><path d="M57 56C34 35 39 67 52 61Q45 78 57 65Q69 78 62 61C75 67 80 35 57 56Z" fill="#A78BFA" stroke="#7C3AED"/>',
  rainbow_window: () => box(5,5,70,66,'#E0F2FE','#FBBF24',14)+
    `<g transform="translate(0 5)">${rainbow}</g><g transform="translate(9 36) scale(.45)">${cloud}</g><g transform="translate(40 36) scale(.45)">${cloud}</g>`+
    line('M40 6V68M7 51H73','#FFF',2.5),
  gift_box: ({state}) => box(10,32,60,43,'#7DD3FC','#0284C7',3)+box(34,33,12,41,'#FDE047','#FBBF24',2)+
    (state?.open?`${star(26,21,'#F472B6')}${star(52,16,'#A78BFA')}<g transform="translate(0 -12) rotate(-15 40 28)">${box(6,22,68,15,'#BAE6FD','#0284C7')}${bow}</g>`:box(6,22,68,15,'#BAE6FD','#0284C7')+bow),
  flower_light: ({state}) => (state?.on?dot(40,36,34,'#FEF08A'):'')+line('M40 37Q40 66 60 65','#10B981',5)+
    '<path d="M46 60Q60 44 70 54Q67 68 46 60Z" fill="#34D399"/>'+
    [[25,28],[39,18],[54,26],[52,43],[29,45]].map(([x,y])=>dot(x,y,13,state?.on?'#FDE047':'#F9A8D4')).join('')+dot(40,33,10,'#FFF7D6'),
  moon_sofa: ({state}) => box(11,64,10,13,'#A78BFA')+box(59,64,10,13,'#A78BFA')+
    '<path d="M7 55Q9 12 35 10Q34 28 57 31Q74 27 75 55Z" fill="#C4B5FD" stroke="#7C3AED" stroke-width="2"/>'+
    box(3,44,74,25,state?.sitting?'#A78BFA':'#DDD6FE','#7C3AED',12)+star(24,31,'#FDE047')+star(56,52,'#FFF'),
  paw_bowl: () => '<path d="M5 28H75L66 66Q40 76 14 66Z" fill="#FB923C" stroke="#C2410C" stroke-width="2"/><ellipse cx="40" cy="28" rx="35" ry="13" fill="#FFF7ED" stroke="#C2410C" stroke-width="2"/>'+
    dot(30,27,5,'#B45309')+dot(43,26,5,'#92400E')+dot(54,30,4,'#B45309')+pawn(40,54,'#FFF'),
  pet_fountain: () => '<ellipse cx="40" cy="65" rx="35" ry="12" fill="#BAE6FD" stroke="#0284C7" stroke-width="2"/><ellipse cx="40" cy="63" rx="26" ry="6" fill="#38BDF8"/><path d="M31 61L35 29H45L49 61Z" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2"/>'+
    line('M40 31Q33 14 23 26M40 31Q47 15 59 32','#38BDF8',4)+dot(20,37,4,'#38BDF8')+dot(62,43,4,'#38BDF8'),
  yarn_basket: () => dot(23,30,15,'#F472B6')+dot(41,24,17,'#A78BFA')+dot(57,36,14,'#34D399')+
    line('M10 28L35 35M29 15L52 30M46 34L66 39','#FFF',2)+'<path d="M7 42H73L63 72H17Z" fill="#FDBA74" stroke="#B45309" stroke-width="2"/>'+
    line('M12 51H68M15 62H65M24 43L27 71M40 43V71M56 43L53 71','#D97706',2),
  cat_tree: () => box(4,70,72,7,'#A78BFA')+box(34,20,13,50,'#FDBA74','#C2410C')+
    line('M35 32H46M35 39H46M35 46H46M35 53H46M35 60H46','#FFF7ED',2)+
    box(10,49,25,7,'#F9A8D4','#DB2777')+box(44,36,32,7,'#F9A8D4','#DB2777')+
    '<path d="M19 28V9L31 15H49L61 9V28Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>'+pawn(40,23,'#FFF'),
  bunny_slide: () => line('M11 68L17 21H32L27 68M14 48H29M15 36H31','#C084FC',5)+
    '<path d="M28 22H38Q43 49 70 62V71Q35 62 28 22Z" fill="#FB923C" stroke="#C2410C" stroke-width="2"/>'+
    '<ellipse cx="22" cy="13" rx="5" ry="11" fill="#F9A8D4"/><ellipse cx="34" cy="13" rx="5" ry="11" fill="#F9A8D4"/>',
  dog_cushion: () => '<path d="M13 23Q0 28 5 43Q0 60 17 63H63Q80 60 75 43Q80 28 67 23Q59 17 52 27H28Q21 17 13 23Z" fill="#FDBA74" stroke="#D97706" stroke-width="3"/>'+
    '<ellipse cx="40" cy="44" rx="27" ry="13" fill="#FEF3C7"/>'+pawn(40,43,'#FB923C'),
  pet_mirror: () => box(34,51,12,23,'#A78BFA')+box(16,70,48,7,'#C4B5FD')+
    '<path d="M13 40Q4 31 14 24Q7 14 19 10Q23 3 34 10Q42 0 50 10Q65 5 67 19Q79 25 68 39Q66 56 40 57Q17 56 13 40Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>'+
    '<ellipse cx="40" cy="34" rx="20" ry="15" fill="#E0F2FE" stroke="#7DD3FC" stroke-width="2"/>'+line('M29 36L39 26M38 40L48 30','#FFF',2),
  toy_tunnel: () => '<path d="M18 16H59Q79 17 76 66H11Q1 30 18 16Z" fill="#2DD4BF" stroke="#0F766E" stroke-width="3"/>'+
    '<path d="M13 65Q4 23 23 23Q42 23 39 65Z" fill="#155E75" stroke="#A7F3D0" stroke-width="3"/>'+line('M38 17Q52 30 49 64M52 17Q67 30 65 64','#FDE047',3),
  rainbow_register: ({state}) => box(14,state?.open?59:55,54,18,'#F9A8D4','#DB2777')+
    '<path d="M17 40L28 21H57L68 48V59H12V48Z" fill="#C4B5FD" stroke="#7C3AED" stroke-width="2"/>'+
    box(29,23,23,13,'#A7F3D0','#10B981',1)+[0,1,2].map(i=>box(25+i*11,44,7,5,['#FB7185','#FBBF24','#34D399'][i],'#FFF',1)).join('')+
    (state?.open?line('M21 64H59','#BE185D',3):''),
  cup_rack: () => box(5,7,70,68,'#FEF3C7','#D97706',6)+line('M6 37H74M6 68H74','#B45309',4)+
    cup(18,23,'#F9A8D4')+cup(39,23,'#C4B5FD')+cup(60,23,'#FDBA74')+cup(27,53,'#86EFAC')+cup(52,53,'#7DD3FC'),
  cookie_jar: () => box(14,18,52,56,'#BAE6FD','#38BDF8',13)+cookie(31,56)+cookie(47,49)+cookie(44,63)+
    box(12,12,56,13,'#F9A8D4','#DB2777')+dot(40,10,6,'#FDE047')+line('M20 33V52','#FFF',3),
  menu_board: () => box(4,9,72,62,'#FDBA74','#B45309',6)+box(10,15,60,50,'#14532D','#1F2937',3)+
    line('M20 30H39M20 41H36M20 52H43','#FFF',2)+star(55,29,'#FDE047')+line('M50 52L62 43','#F9A8D4',3),
  berry_table: ({state}) => box(12,39,9,36,'#FB923C','#C2410C')+box(59,39,9,36,'#FB923C','#C2410C')+
    '<path d="M7 31H73L77 55Q66 62 58 54Q49 62 40 54Q31 62 22 54Q12 62 3 55Z" fill="#FBCFE8" stroke="#DB2777" stroke-width="2"/>'+
    [17,40,63].map(x=>`<g transform="translate(${x} 46) scale(.7)">${berry}</g>`).join('')+(state?.tea?cup(43,15,'#F9A8D4'):''),
  dessert_cart: () => line('M9 33L3 22H13','#D97706',4)+box(9,29,62,34,'#F9A8D4','#DB2777')+
    box(15,37,49,16,'#FFF7ED','#F472B6')+dot(22,69,9,'#A78BFA')+dot(60,69,9,'#A78BFA')+dot(22,69,3,'#FFF')+dot(60,69,3,'#FFF')+
    cookie(26,24)+cup(49,18,'#C4B5FD')+line('M11 31H70','#FDE047',3),
  balloon_stand: () => line('M40 70L22 26M40 70L46 27M40 70L62 41','#A78BFA',2)+
    '<ellipse cx="20" cy="21" rx="15" ry="17" fill="#FB7185"/><ellipse cx="44" cy="18" rx="15" ry="16" fill="#60A5FA"/><ellipse cx="61" cy="36" rx="14" ry="16" fill="#FBBF24"/>'+
    line('M15 13L12 19M39 10L37 16M56 29L53 34','#FFF',2)+box(25,71,31,6,'#C4B5FD'),
  bouquet_rack: ({state}) => box(8,48,64,25,'#FDBA74','#D97706')+line('M14 53H65M14 65H65','#FFF7ED',2)+
    [19,40,61].map((x,i) => {
      const y= i%2 ? 19 : 29;
      return line(`M${x} 47V${y}`,'#10B981',4)+(state?.bloom?blossom(x,y,['#FB7185','#A78BFA','#38BDF8'][i]):dot(x,y,5,'#F472B6'));
    }).join(''),
};
