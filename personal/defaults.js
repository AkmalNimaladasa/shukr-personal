export function defaultSettings() {
  return {
    lat: null, lng: null, city: null, tz: 'UTC', method: 'MuslimWorldLeague', madhab: 'Shafi', highLat: 'auto', mpCityId: null, useMuslimPro: false,
    optionalPrayers: { tahajjud: false, duha: false, witr: false },
    adjust: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
    reminders: { iqamah: false, iqamahAfter: 10, missed: true, kahfThu: true, fridayHour: true, events: true, eventsTime: '20:00', mosqueUpdates: true, quietOn: false, quietFrom: '23:00', quietTo: '05:00', adhanMode: 'sound', adhanVoice: 'madinah', fajrVoice: 'fajr-ramadan', adhanPer: {}, jummah: true, jummahLead: 60, jummahRadius: 5000, prayers: true, sunrise: true, duha: false, tahajjud: false, fastMonThu: false, fastTime: '21:00', preAdhanMin: 0, prayerList: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }, morning: true, evening: true, journal: true, journalTime: '21:00', streak: true, sleep: false, sleepTime: '22:30', friday: true,
      blessings: true, blessingTimes: ['13:00'], akhirah: true, akhirahTimes: ['20:00'], quran: true, quranTime: '19:30', hifz: true, hifzTime: '06:30' },
    akhirahTopics: { qabr: true, qiyamah: true, sirat: true, jannah: true, jahannam: true },
    dhikrGoal: 100, theme: 'auto', palette: 'cream', arabicSize: 28, showTranslit: true, coachTone: 'gentle', hijriAdj: 0,
    sections: {}, homeCards: null, nasheed: false, nasheedVolume: 0.25, haptics: true, alimVoice: 'alloy', alimDeep: false
  };
}
