# Operations

Status: Current

The service is started by `deploy/crumbline.service`. Variables come from a file on the server that belongs to the hosting company. It is not part of this repository. The usual profile for the shop that customers use is `production`; test servers run without a profile.

After a change in `config` the service has to be restarted. Nobody checks automatically which profile a server uses.
