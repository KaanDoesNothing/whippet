import autoprefixer from "autoprefixer";

// Every @style section and imported stylesheet runs through these plugins, after Sass or Less.
export default { plugins: [autoprefixer()] };
