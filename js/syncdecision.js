// Entscheidung bei der Drive-Synchronisation (rein, ohne Netzwerk, damit testbar).
//   local:      updatedAt des lokalen Stands
//   lastRemote: updatedAt der Drive-Datei beim letzten erfolgreichen Abgleich auf DIESEM Gerät ('' = noch nie)
//   remote:     updatedAt der Drive-Datei jetzt (null = keine Datei vorhanden)
//   localEmpty: lokal sind noch keine Daten erfasst
// Ergebnis:
//   'none'          nichts zu tun
//   'upload'        lokaler Stand ist neuer und Drive wurde seither nicht geändert -> sichern
//   'ask-download'  Drive hat einen neueren Stand, lokal ist nichts Ungesichertes -> fragen, ob laden
//   'conflict'      beide haben sich geändert (oder nie abgeglichen) -> Nutzer entscheidet, nie still überschreiben
export function decideSync({ local, lastRemote, remote, localEmpty }) {
  if (!remote) return localEmpty ? 'none' : 'upload';
  if (remote === local) return 'none';
  if (!lastRemote) return localEmpty ? 'ask-download' : 'conflict';
  const localChanged = local > lastRemote;
  const remoteChanged = remote > lastRemote;
  if (localChanged && remoteChanged) return 'conflict';
  if (localChanged) return 'upload';
  if (remoteChanged) return remote > local ? 'ask-download' : 'none';
  return 'none';
}
