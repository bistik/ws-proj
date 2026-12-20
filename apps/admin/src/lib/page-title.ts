const APP_NAME = 'Icecreambat Admin'

// One title format for every route. The section is the page name.
export function pageTitle(section: string) {
  return { title: `${APP_NAME} - ${section}` }
}
