import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import css from "shiki/langs/css.mjs";
import ini from "shiki/langs/ini.mjs";
import json from "shiki/langs/json.mjs";
import lua from "shiki/langs/lua.mjs";
import markdown from "shiki/langs/markdown.mjs";
import python from "shiki/langs/python.mjs";
import shell from "shiki/langs/shellscript.mjs";
import ssh from "shiki/langs/ssh-config.mjs";
import toml from "shiki/langs/toml.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";
import dark from "shiki/themes/github-dark-default.mjs";
import light from "shiki/themes/github-light-default.mjs";

/** The first pattern that fits the path decides. */
const languages: readonly (readonly [RegExp, string])[] = [
  [/\.(?:md|mdx|markdown)$/u, "markdown"],
  [/\.toml$/u, "toml"],
  [/\.jsonc?$/u, "json"],
  [/\.lua$/u, "lua"],
  [/\.ya?ml$/u, "yaml"],
  [/\.(?:[cm]?[jt]s|[jt]sx)$/u, "typescript"],
  [/\.py$/u, "python"],
  [/\.css$/u, "css"],
  [/\.ssh\/config$/u, "ssh-config"],
  [/(?:\.gitconfig|\.ini|\.cfg|\.conf|\.editorconfig)$/u, "ini"],
  // Ruby, but none of it that a shell would not color the same way.
  [/(?:\/Brewfile|\/ignore|\.gitignore)$/u, "shellscript"],
  [/(?:\.(?:sh|bash|zsh)|\/\.(?:zshrc|zshenv|zprofile))$/u, "shellscript"],
];

/** Anything longer takes a while, and nobody reads it here. */
const longest = 60_000;

const languageOf = (path: string, text: string) => {
  const found = languages.find(([pattern]) => pattern.test(path))?.[1];
  const [, program = ""] = /^#!.*?(?<program>\w+)\s*$/mu.exec(text) ?? [];
  if (found !== undefined || !text.startsWith("#!")) {
    return found;
  }
  if (program.startsWith("python")) {
    return "python";
  }
  return program === "node" ? "typescript" : "shellscript";
};

let made: ReturnType<typeof createHighlighterCoreSync> | undefined;
/** Made when the first file is opened, so the page itself starts as fast as before. */
const highlighter = () => {
  made ??= createHighlighterCoreSync({
    engine: createJavaScriptRegexEngine({ forgiving: true }),
    langs: [
      css,
      ini,
      json,
      lua,
      markdown,
      python,
      shell,
      ssh,
      toml,
      typescript,
      yaml,
    ],
    themes: [light, dark],
  });
  return made;
};

export interface Token {
  readonly text: string;
  /** The colors of both themes, as CSS variables. */
  readonly style: Readonly<Record<string, string>>;
}

/** The text line by line, in colored pieces when its language is known. */
export const toLines = (
  text: string,
  path: string
): readonly (readonly Token[])[] => {
  const content = text.replace(/\n$/u, "");
  const lang = languageOf(path, content);
  if (lang === undefined || content.length > longest) {
    return content.split("\n").map((line) => [{ style: {}, text: line }]);
  }
  const { tokens } = highlighter().codeToTokens(content, {
    defaultColor: false,
    lang,
    themes: { dark: dark.name ?? "", light: light.name ?? "" },
    tokenizeMaxLineLength: 1000,
  });
  return tokens.map((line) =>
    line.map(({ content: piece, htmlStyle = {} }) => ({
      style: htmlStyle,
      text: piece,
    }))
  );
};
