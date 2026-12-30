# Crumbline

Order and production planning for a small chain of bakeries. Customers order bread and cakes in the web shop and collect them in a branch.

- `src/crumbline/web`: pages and requests of the web shop
- `src/crumbline/services`: what happens to an order
- `src/crumbline/policies`: rules that can differ between kinds of orders
- `src/crumbline/production`: dough, ovens and labels
- `config`: settings, see `docs/operations.md`
- `docs`: requirements, decisions and notes

Kinds of orders: a *single* order is collected once. A *standing* order repeats every week, for example for a café.

Run the tests with `python -m pytest`.
