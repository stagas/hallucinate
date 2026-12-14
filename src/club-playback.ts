export const berghainPlaybackRoute = '/api/berghain/playback'

export type ClubTrack = { id: string; duration: number }
export type StagePlayback = {
  startedAt: number
  current: ClubTrack
  next: ClubTrack
  upcoming: string[]
  alternatives?: ClubTrack[]
}

// Keep the hall's existing fields and serve both clocks in one round trip.
export type ClubPlayback = StagePlayback & {
  serverTime: number
  receivedAt?: number
  openAir: StagePlayback
}
// No scheduled videos remain when the entire playlist has been blacklisted.
export type PlaybackSchedule = ClubPlayback | null
