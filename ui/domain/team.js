// GTA5RP Discord, «команда-проекта». Keep snowflakes as strings to preserve all digits.
// Never assign a previous incumbent's Discord account to a new name in a Hub snapshot.
const admins = {
  downtown: { head: ['Alessandro Wayne', '478169919783960577'] },
  eclipse: { head: ['Alexander Risen', '201337233628856322'] },
  rockford: { head: ['Sergey Help', '308547698188091393'] },
  redwood: { head: ['Eva Baker', '243084701386932225'] },
  murrieta: { head: ['Jessica Bill', '642373492766932993'] },
  chiliad: { head: ['Neal Caffrey', '254568429133103104'], deputy: ['Robert Griffin', '705762938056605706'] },
  mirror: { head: ['John Legion', '279239113012674561'], deputy: ['Dmitriy Zeze', '406553847730012161'] },
  blaine: { head: ['Deyk Kyed', '259403349961605134'], deputy: ['Ronald Bell', '340716249124438026'] },
}

export function adminProfile({server, role, nickname}) {
  const match = admins[server]?.[role]
  return match && match[0] === nickname ? match[1] : null
}

export const projectTeam = [
  { title: 'Специальные администраторы', members: [
    ['appolo', '247020476411412480'],
    ['Tony Albonese', '247738575976660992'],
  ] },
  { title: 'Глава технического отдела', members: [
    ['Ward', '319167860939161601'],
  ] },
]
