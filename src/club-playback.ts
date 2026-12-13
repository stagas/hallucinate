export const berghainPlaybackRoute = '/api/berghain/playback'

export type ClubTrack = { id: string; duration: number }
export type ClubPlayback = {
  serverTime: number
  receivedAt?: number
  startedAt: number
  current: ClubTrack
  next: ClubTrack
  upcoming: string[]
  alternatives?: ClubTrack[]
}
