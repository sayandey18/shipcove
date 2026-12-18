/**
 * Environment settings. Each is read as SHIPCOVE_<NAME>, or else as
 * WPSHIP_<NAME>, the name it had before the project was renamed, so scripts
 * and CI jobs that still set the old name keep working.
 */
export function envSetting(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return envSettingWithName(name, env)?.value;
}

/** Like envSetting, and also says which variable it came from (for messages). */
export function envSettingWithName(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): { value: string; variable: string } | undefined {
  for (const variable of [`SHIPCOVE_${name}`, `WPSHIP_${name}`]) {
    const value = env[variable];
    if (value !== undefined) return { value, variable };
  }
  return undefined;
}
