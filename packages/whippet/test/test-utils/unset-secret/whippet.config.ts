// A config imported before WHIPPET_SECRET was set, as an earlier test of the run may do: its secret stays empty
// for the rest of the run, because the module is cached (decision 0926). Sessions need the secret.
export default {
  secret: "",
  session: {},
};
