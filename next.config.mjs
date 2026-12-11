/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  experimental: {
    serverComponentsExternalPackages: ["archiver"],
    outputFileTracingExcludes: {
      "*": [
        "**/Application Data/**",
        "**/AppData/**",
        "**/Local Settings/**"
      ]
    }
  }
};

export default nextConfig;
