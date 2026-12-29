import json
R = '/opt/data/projects/shukr/public/data/'
d = json.load(open(R + 'wp-istighfar.json'))
d['gem'] = {
  'promise': [
    {'s': 71, 'a': [10, 11, 12], 'head': 'The promise of Nuh ﷺ: rain, wealth, children, gardens and rivers', 'note': 'Allah links seeking forgiveness directly to rain, wealth, children, gardens and rivers — five kinds of provision in three ayat.'},
    {'s': 11, 'a': [3], 'head': 'A good life — “good sustenance until a stated term”', 'note': 'Istighfar and returning to Allah (tawbah) together: sustenance in this life and grace in the next.'},
    {'s': 11, 'a': [52], 'head': 'Hud ﷺ: rain and “strength added to your strength”', 'note': 'Ibn Kathir: this covers strength in wealth, children and power.'},
    {'s': 8, 'a': [33], 'head': 'A shield from punishment', 'note': 'As long as people keep seeking forgiveness, Allah does not punish them.'},
    {'s': 65, 'a': [2, 3], 'head': 'Provision from where you never expected', 'note': 'Promised to whoever has taqwa (mindfulness of Allah) and trusts Him — istighfar is the door back to taqwa.'}],
  'salaf': [
    {'who': 'Al-Hasan al-Basri', 'text': 'Four men came to him: one complained of drought, one of poverty, one of having no children, one that his garden was dry. He told each of them: “Seek Allah’s forgiveness.” When asked why he gave one answer to four problems, he recited Nuh 71:10–12.', 'src': 'Reported by al-Qurtubi in his tafsir of Surah Nuh'},
    {'who': 'Umar ibn al-Khattab', 'text': 'He went out to pray for rain and did nothing but seek forgiveness until he returned. Asked why, he said: “I sought rain through the keys of the sky,” and recited 71:10–11.', 'src': 'Reported by Ibn Kathir in his tafsir of Surah Nuh'}],
  'conditions': [
    ['Stop the sin', 'Istighfar while insisting on a sin is weak. Leave it now — or start leaving it.'],
    ['Regret it', 'Genuine remorse in the heart. The Prophet ﷺ said: “Regret is repentance” (Ibn Majah 4252, sahih).'],
    ['Resolve not to return', 'Sincerely intend not to go back, even if you slip later — then repent again.'],
    ['Return people’s rights', 'If the sin involved someone else — money, honour, a debt — return it or seek their pardon.'],
    ['Say it with presence', 'Your heart should mean what your tongue says. Slow down, understand the words.']],
  'plan': [
    {'id': 'sayyid_am', 'time': 'Morning (after Fajr)', 'what': 'Sayyid al-Istighfar ×1', 'why': '“Whoever says it during the day with firm faith and dies that day before evening is among the people of Jannah” (Bukhari 6306).', 'formula': 'sayyid'},
    {'id': 'hundred', 'time': 'Through the day', 'what': 'Istighfar ×100 (at least)', 'why': 'The Prophet ﷺ — who was already forgiven — sought forgiveness 100 times a day (Muslim 2702) and more than 70 times (Bukhari 6307).', 'formula': 'atub'},
    {'id': 'sitting', 'time': 'In any sitting', 'what': '“Rabbighfir lī wa tub ʿalayya…” ×100', 'why': 'Ibn Umar counted the Prophet ﷺ saying it 100 times in one sitting (Abu Dawud 1516, Tirmidhi 3434 — sahih).', 'formula': 'tawwab'},
    {'id': 'azim', 'time': 'Any time ×3', 'what': '“Astaghfirullāh al-ʿAẓīm alladhī lā ilāha illā Huwa…”', 'why': 'Whoever says it is forgiven, even if he fled from battle (Tirmidhi 3577, Abu Dawud 1517 — sahih).', 'formula': 'azim'},
    {'id': 'sahar', 'time': 'Last third of the night (before Fajr)', 'what': 'Tahajjud + istighfar at sahar', 'why': 'Allah praises “those who seek forgiveness before dawn” (3:17, 51:18). Allah descends and asks: “Who seeks My forgiveness, that I may forgive him?” (Bukhari 1145).', 'formula': 'atub'},
    {'id': 'sayyid_pm', 'time': 'Evening (after Maghrib)', 'what': 'Sayyid al-Istighfar ×1', 'why': '“…and whoever says it at night with firm faith and dies before morning is among the people of Jannah” (Bukhari 6306).', 'formula': 'sayyid'}],
  'tahajjud': [
    ['When', 'The last third of the night is best. Example: Maghrib 6:00 pm, Fajr 5:00 am → the night is 11 h, so the last third starts around 1:20 am. Any time after Isha counts.'],
    ['How', 'Pray two rakʿat at a time, as many as you can, then finish with an odd number (Witr) — the Prophet ﷺ taught this (Bukhari 472). Even 2 rakʿat + 1 Witr is tahajjud.'],
    ['The secret', 'Allah descends to the nearest heaven in the last third and says: “Who is calling Me, that I may answer? Who is asking Me, that I may give? Who seeks My forgiveness, that I may forgive?” (Bukhari 1145, Muslim 758).'],
    ['Its rank', '“The best prayer after the obligatory prayers is the night prayer” (Muslim 1163).'],
    ['At sahar', 'After your rakʿat, sit and seek forgiveness until Fajr — this is exactly who Allah praises in 3:17 and 51:18. Then make du‘a for your provision, debts and family.'],
    ['Make it easy', 'Sleep early, make wudu before bed, set an alarm 20 minutes before Fajr. If you miss it, the Prophet ﷺ made it up in the day (Muslim 746).']],
  'honesty': 'A popular narration — “Whoever persists in istighfar, Allah will give him a way out of every distress and provide for him from where he does not expect” (Abu Dawud 1518, Ibn Majah 3819) — is graded weak (daʿīf) by al-Albani and Shuʿayb al-Arnaʾūṭ. Shukr only presents it with this label. Its meaning is supported by the Qur’an itself (11:3, 65:2–3, 71:10–12). Istighfar is worship, not a transaction: Allah gives provision as He wills — wealth, peace, barakah, or something better saved for you. Keep working hard and earning halal; istighfar opens the doors.',
  'hadith': [
    ['“Glad tidings to whoever finds in their record of deeds a lot of istighfar.”', 'Ibn Majah 3818 · sahih'],
    ['“O son of Adam, if your sins reached the clouds of the sky and then you asked My forgiveness, I would forgive you.”', 'Tirmidhi 3540 · hadith qudsi · sahih'],
    ['“By Allah, I seek Allah’s forgiveness and repent to Him more than seventy times a day.”', 'Bukhari 6307'],
    ['“Sometimes a cloud covers my heart, and I seek Allah’s forgiveness a hundred times a day.”', 'Muslim 2702']]}
json.dump(d, open(R + 'wp-istighfar.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('ok', len(json.dumps(d, ensure_ascii=False)) // 1024, 'KB', [f['id'] for f in d['formulas']])
