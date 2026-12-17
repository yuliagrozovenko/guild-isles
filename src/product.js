export const GAME = 'guild-isles'
export const PRODUCT = 'royal_flag'
export const EFFECT = 'pearl_fleet'
export const BALANCE = 'credits'
export const UNIT = 'монет'
// amount — количество расходуемых монет, а не цена: ноль означает постоянное оформление.
export const catalog = Object.freeze({
  [PRODUCT]: { name: 'Флаг адмирала', description: 'Особое оформление', amount: 0 },
  [EFFECT]: {
    name: 'Жемчужный флот',
    description: 'Парус с золотой звездой, сияние маршрутов и жемчужные кольца у своих портов',
    amount: 0,
  },
  guild_isles_100: { name: '100 монет', amount: 100 },
  guild_isles_500: { name: '500 монет', amount: 500 },
})
export const ids = Object.keys(catalog)
