import { Html, Head, Main, NextScript } from "next/document";
import { THEME_BOOT_SCRIPT } from "../utils/theme";

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        {/* Paint in the saved colour theme before the page renders. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;700;900&display=swap" rel="stylesheet" />
      </Head>
      <body className="antialiased">
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
