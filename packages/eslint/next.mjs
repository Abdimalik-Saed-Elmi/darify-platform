import base from "./base.mjs";
import globals from "globals";

/** apps/web. Browser globals on top of the base; eslint-config-next is added by the app itself,
 *  because it must stay on the version that matches the app's own Next release. */
export default [
  ...base,
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
];
